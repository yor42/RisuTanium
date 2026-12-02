import { DBState } from 'src/ts/stores.svelte'
import { pickHashRand } from 'src/ts/util'
import type { RisuModule } from 'src/ts/process/modules'
import { acquireModule, ModuleAcquireError } from 'src/ts/storage/store2/moduleAcquire'
import { REGEX_STAGES } from 'src/ts/studio/edit/regexEntry'
import { type MCPTool, MCPToolHandler, type RPCToolCallContent } from '../mcplib'
import { bindingProblem, type RisuWriteContext } from './approvalBinding'
import { applyLoreSet, applyRegexSet, locateLore, locateRegex, MODULE_LUA_REFUSAL, moduleNotFound as moduleNotFoundText, renamedNote } from './writePlan'
import { loreDisplayName, parseWriteArgs, regexDisplayName, type WriteArgs } from './writeRules'

const reply = (text: string): RPCToolCallContent[] => [{ type: 'text', text }]

const moduleNotFound = (id: string): RPCToolCallContent[] => reply(moduleNotFoundText(id))

export class ModuleHandler extends MCPToolHandler {
  /**
   * Runs `run` on the live slot of module `id`, loading the body first when the slot is a module stub. The handle is
   * released once `run` has finished with the module, and a load failure is the tool's error text, never a throw.
   */
  private async withModule(
    id: string,
    run: (module: RisuModule) => Promise<RPCToolCallContent[]>,
  ): Promise<RPCToolCallContent[]> {
    let acquired: Awaited<ReturnType<typeof acquireModule>>
    try {
      acquired = await acquireModule(id)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      const text = error instanceof ModuleAcquireError
        ? `Error: ${reason}`
        : `Error: Module with ID ${id} could not be loaded: ${reason}`
      return [{ type: 'text', text }]
    }
    if (!acquired || acquired.module.mcp) {
      acquired?.release()
      return moduleNotFound(id)
    }
    try {
      return await run(acquired.module)
    } finally {
      acquired.release()
    }
  }

  /**
   * The shared shape of a module write: validate the arguments first (before any lookup or load), load the module,
   * then run the synchronous part (address, binding check, apply) with no await in between, so the binding is
   * compared against the very state it is applied to.
   */
  private async writeModule(
    tool: string,
    rawArgs: unknown,
    run: (module: RisuModule, a: WriteArgs) => RPCToolCallContent[],
  ): Promise<RPCToolCallContent[]> {
    const parsed = parseWriteArgs(tool, rawArgs)
    if ('error' in parsed) {
      return reply(parsed.error)
    }
    const a = parsed.args
    return this.withModule(a.id, async (module) => run(module, a))
  }

  getTools(): MCPTool[] {
    return [
      {
        description: 'List installed RisuTanium modules (excluding MCP modules).',
        inputSchema: {
          properties: {
            count: {
              default: 100,
              description: 'The maximum number of modules to return.',
              maximum: 100,
              type: 'integer',
            },
            offset: {
              description: 'The number of modules to skip for pagination.',
              type: 'integer',
            },
          },
          required: [],
          type: 'object',
        },
        name: 'risu-list-modules',
      },
      {
        description: 'Get information about a specific RisuTanium module.',
        inputSchema: {
          properties: {
            fields: {
              description: 'Specific fields to include in the result.',
              items: {
                enum: [
                  'backgroundEmbedding',
                  'customModuleToggle',
                  'description',
                  'enabled',
                  'id',
                  'lowLevelAccess',
                  'name',
                ],
                type: 'string',
              },
              type: 'array',
            },
            id: {
              description: 'The ID of the module.',
              type: 'string',
            },
          },
          required: ['id'],
          type: 'object',
        },
        name: 'risu-get-module-info',
      },
      {
        description: 'Set information about a specific RisuTanium module. lowLevelAccess is read-only here: the user changes it in the module settings.',
        inputSchema: {
          additionalProperties: false,
          properties: {
            data: {
              additionalProperties: false,
              description: 'A map of fields to their new values. All fields are written, or none; it must set at least one.',
              properties: {
                backgroundEmbedding: { type: 'string' },
                customModuleToggle: { type: 'string' },
                description: { type: 'string' },
                enabled: { type: 'boolean' },
                name: { type: 'string' },
              },
              type: 'object',
            },
            id: {
              description: 'The ID of the module.',
              type: 'string',
            },
          },
          required: ['data', 'id'],
          type: 'object',
        },
        name: 'risu-set-module-info',
      },
      {
        description: 'List the lorebooks of a RisuTanium module.',
        inputSchema: {
          properties: {
            count: {
              default: 100,
              description: 'The maximum number of lorebooks to return.',
              maximum: 100,
              type: 'integer',
            },
            id: {
              description: 'The ID of the module.',
              type: 'string',
            },
            offset: {
              description: 'The number of lorebooks to skip for pagination.',
              type: 'integer',
            },
          },
          required: ['id'],
          type: 'object',
        },
        name: 'risu-list-module-lorebooks',
      },
      {
        description: 'Get lorebooks with specific names from a RisuTanium module.',
        inputSchema: {
          properties: {
            id: {
              description: 'The ID of the module.',
              type: 'string',
            },
            names: {
              description: 'The names of the lorebooks to retrieve.',
              items: { type: 'string' },
              type: 'array',
            },
          },
          required: ['id', 'names'],
          type: 'object',
        },
        name: 'risu-get-module-lorebook',
      },
      {
        description: 'Update an existing lorebook of a RisuTanium module, or create a new one when "create" is true. A name that does not exist is refused unless "create" is true.',
        inputSchema: {
          additionalProperties: false,
          properties: {
            alwaysActive: {
              description: 'If true, the lorebook is always active regardless of keywords. The keys are kept.',
              type: 'boolean',
            },
            content: {
              description: 'The text content to be inserted into the context.',
              type: 'string',
            },
            create: {
              description: 'Set to true to add a new lorebook named "name". Refused when one with that name exists.',
              type: 'boolean',
            },
            id: {
              description: 'The ID of the module.',
              type: 'string',
            },
            index: {
              description: 'The position of the lorebook in the list, from the list tool. Required when several lorebooks share the name.',
              type: 'integer',
            },
            keys: {
              description: 'An array of keywords that activate this lorebook.',
              items: { type: 'string' },
              type: 'array',
            },
            name: {
              description: 'The name of the lorebook to update.',
              type: 'string',
            },
            newName: {
              description: 'Optional new name for the lorebook.',
              type: 'string',
            },
          },
          required: ['id', 'name'],
          type: 'object',
        },
        name: 'risu-set-module-lorebook',
      },
      {
        description: 'Delete a lorebook from a RisuTanium module.',
        inputSchema: {
          additionalProperties: false,
          properties: {
            id: {
              description: 'The ID of the module.',
              type: 'string',
            },
            index: {
              description: 'The position of the lorebook in the list. Required when several lorebooks share the name.',
              type: 'integer',
            },
            name: {
              description: 'The name of the lorebook to delete.',
              type: 'string',
            },
          },
          required: ['id', 'name'],
          type: 'object',
        },
        name: 'risu-delete-module-lorebook',
      },
      {
        description: 'Get regex scripts from a RisuTanium module.',
        inputSchema: {
          properties: {
            id: {
              description: 'The ID of the module.',
              type: 'string',
            },
          },
          required: ['id'],
          type: 'object',
        },
        name: 'risu-get-module-regex-scripts',
      },
      {
        description: 'Update an existing regex script in a RisuTanium module, or create a new one when "create" is true. A name that does not exist is refused unless "create" is true.',
        inputSchema: {
          additionalProperties: false,
          properties: {
            ableFlag: {
              description: 'Set to true to use the custom "flag" string.',
              type: 'boolean',
            },
            create: {
              description: 'Set to true to add a new script named "name". Refused when one with that name exists.',
              type: 'boolean',
            },
            flag: {
              description: 'Regex flags (e.g., "g", "i", "m") used when "ableFlag" is true.',
              type: 'string',
            },
            id: {
              description: 'The ID of the module.',
              type: 'string',
            },
            in: {
              description: 'The regex pattern to match.',
              type: 'string',
            },
            index: {
              description: 'The position of the script in the list, from the list tool. Required when several scripts share the name.',
              type: 'integer',
            },
            name: {
              description: 'The name of the script to update.',
              type: 'string',
            },
            newName: {
              description: 'Optional new name for the script.',
              type: 'string',
            },
            out: {
              description: 'The string to replace matches with.',
              type: 'string',
            },
            type: {
              description: 'The hook where the regex is applied.',
              enum: [...REGEX_STAGES],
              type: 'string',
            },
          },
          required: ['id', 'name'],
          type: 'object',
        },
        name: 'risu-set-module-regex-script',
      },
      {
        description: 'Delete a regex script from a RisuTanium module.',
        inputSchema: {
          additionalProperties: false,
          properties: {
            id: {
              description: 'The ID of the module.',
              type: 'string',
            },
            index: {
              description: 'The position of the script in the list. Required when several scripts share the name.',
              type: 'integer',
            },
            name: {
              description: 'The name of the regex script to delete.',
              type: 'string',
            },
          },
          required: ['id', 'name'],
          type: 'object',
        },
        name: 'risu-delete-module-regex-script',
      },
      {
        description: 'Get the Lua script from a RisuTanium module trigger.',
        inputSchema: {
          properties: {
            id: {
              description: 'The ID of the module.',
              type: 'string',
            },
          },
          required: ['id'],
          type: 'object',
        },
        name: 'risu-get-module-lua-script',
      },
      {
        description: 'Update the Lua script of a RisuTanium module. An empty "code" clears the script.',
        inputSchema: {
          additionalProperties: false,
          properties: {
            code: {
              description: 'The new Lua code.',
              type: 'string',
            },
            id: {
              description: 'The ID of the module.',
              type: 'string',
            },
          },
          required: ['code', 'id'],
          type: 'object',
        },
        name: 'risu-set-module-lua-script',
      },
    ]
  }

  async handle(toolName: string, args: Record<string, any>, ctx?: RisuWriteContext): Promise<RPCToolCallContent[] | null> {
    switch (toolName) {
      case 'risu-list-modules':
        return await this.listModules(args.count, args.offset)
      case 'risu-get-module-info':
        return await this.getModuleInfo(args.id, args.fields)
      case 'risu-set-module-info':
        return await this.setModuleInfo(args, ctx)
      case 'risu-list-module-lorebooks':
        return await this.listModuleLorebooks(args.id, args.count, args.offset)
      case 'risu-get-module-lorebook':
        return await this.getModuleLorebook(args.id, args.names)
      case 'risu-set-module-lorebook':
        return await this.setModuleLorebook(args, ctx)
      case 'risu-delete-module-lorebook':
        return await this.deleteModuleLorebook(args, ctx)
      case 'risu-get-module-regex-scripts':
        return await this.getModuleRegexScripts(args.id)
      case 'risu-set-module-regex-script':
        return await this.setModuleRegexScript(args, ctx)
      case 'risu-delete-module-regex-script':
        return await this.deleteModuleRegexScript(args, ctx)
      case 'risu-get-module-lua-script':
        return await this.getModuleLuaScript(args.id)
      case 'risu-set-module-lua-script':
        return await this.setModuleLuaScript(args, ctx)
    }
    return null
  }

  async listModules(count: number = 100, offset: number = 0): Promise<RPCToolCallContent[]> {
    if (count > 100) count = 100
    if (count < 1) count = 1
    if (offset < 0) offset = 0

    const modules = DBState.db.modules.filter((m) => !m.mcp)
    const enabledModules = new Set(DBState.db.enabledModules || [])

    const slicedModules = modules.slice(offset, offset + count)

    const result = slicedModules.map((m) => ({
      id: m.id,
      name: m.name,
      description: m.description,
      enabled: enabledModules.has(m.id),
    }))

    return [
      {
        type: 'text',
        text: JSON.stringify(result),
      },
    ]
  }

  async getModuleInfo(id: string, fields?: string[]): Promise<RPCToolCallContent[]> {
    return this.withModule(id, async (module) => {

      const enabledModules = new Set(DBState.db.enabledModules || [])
      const defaultFields = ['name', 'description', 'id', 'enabled']
      const targetFields = fields && fields.length > 0 ? fields : defaultFields

      const allowedFields = new Set([
        'name',
        'description',
        'id',
        'enabled',
        'lowLevelAccess',
        'backgroundEmbedding',
        'customModuleToggle',
      ])

      const obj: any = {}
      for (const field of targetFields) {
        // TODO: Guard against field
        if (!allowedFields.has(field)) continue

        if (field === 'enabled') {
          obj.enabled = enabledModules.has(module.id)
        } else {
          const val = module[field]
          if (val !== undefined) {
            obj[field] = val
          }
        }
      }

      return [
        {
          type: 'text',
          text: JSON.stringify(obj),
        },
      ]
    })
  }

  async setModuleInfo(rawArgs: unknown, ctx?: RisuWriteContext): Promise<RPCToolCallContent[]> {
    return this.writeModule('risu-set-module-info', rawArgs, (module, a) => {
      const data = a.data ?? {}
      // Enabling runs the module's Lua with whatever lowLevelAccess it has, so the approved value is bound.
      const problem = bindingProblem(ctx?.writeAuthority, {
        target: module.id, entry: null, lowLevelAccess: data.enabled === true ? module.lowLevelAccess === true : null,
      })
      if (problem) {
        return reply(problem)
      }

      // Every field was validated up front, so the fields are applied together.
      if (data.name !== undefined) module.name = data.name
      if (data.description !== undefined) module.description = data.description
      if (data.backgroundEmbedding !== undefined) module.backgroundEmbedding = data.backgroundEmbedding
      if (data.customModuleToggle !== undefined) module.customModuleToggle = data.customModuleToggle
      if (data.enabled !== undefined) {
        const enabledModules = new Set(DBState.db.enabledModules || [])
        if (data.enabled) {
          enabledModules.add(a.id)
        } else {
          enabledModules.delete(a.id)
        }
        DBState.db.enabledModules = Array.from(enabledModules)
      }

      return reply(`Successfully updated module ${module.name || a.id}`)
    })
  }

  async listModuleLorebooks(id: string, count: number = 100, offset: number = 0): Promise<RPCToolCallContent[]> {
    return this.withModule(id, async (module) => {

      if (count > 100) count = 100
      if (count < 1) count = 1
      if (offset < 0) offset = 0

      const lorebook = (module.lorebook || []).slice(offset, offset + count)
      const organized = lorebook.map((entry, i) => {
        return {
          index: offset + i,
          alwaysActive: entry.alwaysActive,
          keys: entry.key,
          name: entry.comment || 'Unnamed ' + pickHashRand(5515, entry.content),
        }
      })

      return [
        {
          type: 'text',
          text: JSON.stringify(organized),
        },
      ]
    })
  }

  async getModuleLorebook(id: string, names: string[]): Promise<RPCToolCallContent[]> {
    return this.withModule(id, async (module) => {

      const entries = (module.lorebook || []).flatMap((l, index) => {
        const displayName = l.comment || 'Unnamed ' + pickHashRand(5515, l.content)
        return names.includes(displayName) ? [{ entry: l, index }] : []
      })

      if (entries.length === 0) {
        return [
          {
            type: 'text',
            text: `Error: Lorebook entries with names "${names.join(', ')}" not found.`,
          },
        ]
      }

      const result = entries.map(({ entry, index }) => ({
        index,
        alwaysActive: entry.alwaysActive,
        content: entry.content,
        keys: entry.key,
        name: entry.comment || 'Unnamed ' + pickHashRand(5515, entry.content),
      }))

      return [
        {
          type: 'text',
          text: JSON.stringify(result),
        },
      ]
    })
  }

  async setModuleLorebook(rawArgs: unknown, ctx?: RisuWriteContext): Promise<RPCToolCallContent[]> {
    const tool = 'risu-set-module-lorebook'
    return this.writeModule(tool, rawArgs, (module, a) => {
      const name = a.name ?? ''
      const where = locateLore(module.lorebook ?? [], tool, a)
      if ('error' in where) {
        return reply(where.error)
      }
      const problem = bindingProblem(ctx?.writeAuthority, { target: module.id, entry: where.binding, lowLevelAccess: null })
      if (problem) {
        return reply(problem)
      }

      if (!module.lorebook) {
        module.lorebook = []
      }
      applyLoreSet(module.lorebook, where, a)
      if (where.mode === 'create') {
        return reply(`Successfully added lorebook entry "${name}" to module ${module.name}`)
      }
      const list = module.lorebook
      return reply(`Successfully updated lorebook entry "${name}" in module ${module.name}${renamedNote(name, () => loreDisplayName(list[where.index]))}`)
    })
  }

  async deleteModuleLorebook(rawArgs: unknown, ctx?: RisuWriteContext): Promise<RPCToolCallContent[]> {
    const tool = 'risu-delete-module-lorebook'
    return this.writeModule(tool, rawArgs, (module, a) => {
      const where = locateLore(module.lorebook ?? [], tool, a)
      if ('error' in where || where.mode !== 'existing') {
        return reply('error' in where ? where.error : 'Error: Lorebook entry not found.')
      }
      const problem = bindingProblem(ctx?.writeAuthority, { target: module.id, entry: where.binding, lowLevelAccess: null })
      if (problem) {
        return reply(problem)
      }

      module.lorebook.splice(where.index, 1)

      return reply(`Successfully deleted lorebook entry "${a.name}" from module ${module.name}`)
    })
  }

  async getModuleRegexScripts(id: string): Promise<RPCToolCallContent[]> {
    return this.withModule(id, async (module) => {

      const organized = (module.regex || []).map((script, index) => {
        return {
          index,
          comment: script.comment || 'Unnamed ' + pickHashRand(5515, script.in + script.out),
          in: script.in,
          out: script.out,
          type: script.type,
          flag: script.flag,
          ableFlag: script.ableFlag,
        }
      })

      return [
        {
          type: 'text',
          text: JSON.stringify(organized),
        },
      ]
    })
  }

  async setModuleRegexScript(rawArgs: unknown, ctx?: RisuWriteContext): Promise<RPCToolCallContent[]> {
    const tool = 'risu-set-module-regex-script'
    return this.writeModule(tool, rawArgs, (module, a) => {
      const name = a.name ?? ''
      const where = locateRegex(module.regex ?? [], tool, a)
      if ('error' in where) {
        return reply(where.error)
      }
      const problem = bindingProblem(ctx?.writeAuthority, { target: module.id, entry: where.binding, lowLevelAccess: null })
      if (problem) {
        return reply(problem)
      }

      if (!module.regex) {
        module.regex = []
      }
      applyRegexSet(module.regex, where, a)
      if (where.mode === 'create') {
        return reply(`Successfully added regex script "${name}" to module ${module.name}`)
      }
      const list = module.regex
      return reply(`Successfully updated regex script "${name}" in module ${module.name}${renamedNote(name, () => regexDisplayName(list[where.index]))}`)
    })
  }

  async deleteModuleRegexScript(rawArgs: unknown, ctx?: RisuWriteContext): Promise<RPCToolCallContent[]> {
    const tool = 'risu-delete-module-regex-script'
    return this.writeModule(tool, rawArgs, (module, a) => {
      const where = locateRegex(module.regex ?? [], tool, a)
      if ('error' in where || where.mode !== 'existing') {
        return reply('error' in where ? where.error : 'Error: Regex script not found.')
      }
      const problem = bindingProblem(ctx?.writeAuthority, { target: module.id, entry: where.binding, lowLevelAccess: null })
      if (problem) {
        return reply(problem)
      }

      module.regex.splice(where.index, 1)

      return reply(`Successfully deleted regex script "${a.name}" from module ${module.name}`)
    })
  }

  async getModuleLuaScript(id: string): Promise<RPCToolCallContent[]> {
    return this.withModule(id, async (module) => {

      const firstTrigger = module.trigger?.[0]
      if (firstTrigger?.effect?.[0]?.type === 'triggerlua' && firstTrigger.effect[0].code.trim().length > 0) {
        return [
          {
            type: 'text',
            text: firstTrigger.effect[0].code,
          },
        ]
      }

      return [
        {
          type: 'text',
          text: 'Error: This module does not contain a Lua trigger.',
        },
      ]
    })
  }

  async setModuleLuaScript(rawArgs: unknown, ctx?: RisuWriteContext): Promise<RPCToolCallContent[]> {
    return this.writeModule('risu-set-module-lua-script', rawArgs, (module, a) => {
      const first = module.trigger?.[0]?.effect?.[0]
      if (first?.type !== 'triggerlua') {
        return reply(MODULE_LUA_REFUSAL)
      }
      // The approval showed the lowLevelAccess this Lua runs with; a change since then is refused.
      const problem = bindingProblem(ctx?.writeAuthority, { target: module.id, entry: null, lowLevelAccess: module.lowLevelAccess === true })
      if (problem) {
        return reply(problem)
      }

      first.code = a.code ?? ''
      return reply(`Successfully updated Lua script for module ${module.name}`)
    })
  }
}
