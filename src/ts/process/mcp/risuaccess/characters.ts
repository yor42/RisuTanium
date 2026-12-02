import { type character, type groupChat } from 'src/ts/storage/database.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { pickHashRand } from 'src/ts/util'
import type { RunSubject } from '../../chatOrigin'
import { REGEX_STAGES } from 'src/ts/studio/edit/regexEntry'
import { type MCPTool, MCPToolHandler, type RPCToolCallContent } from '../mcplib'
import { bindingProblem, type RisuWriteContext } from './approvalBinding'
import { CharacterMatchError, getCharacterForRead, getCharacterForWrite, noteWrite, recheckCharacterForWrite } from './utils'
import {
  applyLoreSet, applyRegexSet, CHARACTER_LUA_REFUSAL, characterNotFound, GROUP_REFUSAL, locateAsset, locateLore, locateRegex, renamedNote,
} from './writePlan'
import { assetReferenceNote, assetReferences, loreDisplayName, parseWriteArgs, regexDisplayName, type WriteArgs } from './writeRules'

const reply = (text: string): RPCToolCallContent[] => [{ type: 'text', text }]

export class CharacterHandler extends MCPToolHandler {
  getTools(): MCPTool[] {
    return [
      {
        description: 'Get basic information about a RisuTanium character.',
        inputSchema: {
          properties: {
            fields: {
              description: 'Specific fields to include in the result.',
              items: {
                enum: [
                  'alternateGreetings',
                  'backgroundEmbedding',
                  'description',
                  'greeting',
                  'id',
                  'name',
                  'replaceGlobalNote',
                ],
                type: 'string',
              },
              type: 'array',
            },
            id: {
              description: 'The ID or name of the character. Use an empty string for the currently selected character.',
              type: 'string',
            },
          },
          required: ['id'],
          type: 'object',
        },
        name: 'risu-get-character-info',
      },
      {
        description: 'List the lorebooks of a RisuTanium character.',
        inputSchema: {
          properties: {
            count: {
              default: 100,
              description: 'The maximum number of lorebooks to return.',
              type: 'integer',
            },
            id: {
              description: 'The ID or name of the character. Use an empty string for the currently selected character.',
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
        name: 'risu-list-character-lorebooks',
      },
      {
        description: 'Get lorebooks with specific names from a RisuTanium character.',
        inputSchema: {
          properties: {
            id: {
              description: 'The ID or name of the character. Use an empty string for the currently selected character.',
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
        name: 'risu-get-character-lorebook',
      },
      {
        description: 'Set basic information about a RisuTanium character.',
        inputSchema: {
          additionalProperties: false,
          properties: {
            data: {
              additionalProperties: false,
              description: 'A map of fields to their new values. All fields are written, or none; it must set at least one.',
              properties: {
                alternateGreetings: {
                  items: { type: 'string' },
                  type: 'array',
                },
                backgroundEmbedding: { type: 'string' },
                description: { type: 'string' },
                greeting: { type: 'string' },
                name: { type: 'string' },
                replaceGlobalNote: { type: 'string' },
              },
              type: 'object',
            },
            id: {
              description: 'The ID or name of the character. Use an empty string for the currently selected character.',
              type: 'string',
            },
          },
          required: ['data', 'id'],
          type: 'object',
        },
        name: 'risu-set-character-info',
      },
      {
        description: 'Update an existing lorebook of a RisuTanium character, or create a new one when "create" is true. A name that does not exist is refused unless "create" is true.',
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
              description: 'The ID or name of the character. Use an empty string for the currently selected character.',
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
        name: 'risu-set-character-lorebook',
      },
      {
        description: 'Delete a lorebook from a RisuTanium character.',
        inputSchema: {
          additionalProperties: false,
          properties: {
            id: {
              description: 'The ID or name of the character. Use an empty string for the currently selected character.',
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
        name: 'risu-delete-character-lorebook',
      },
      {
        description: 'Get regex scripts from a RisuTanium character.',
        inputSchema: {
          properties: {
            id: {
              description: 'The ID or name of the character. Use an empty string for the currently selected character.',
              type: 'string',
            },
          },
          required: ['id'],
          type: 'object',
        },
        name: 'risu-get-character-regex-scripts',
      },
      {
        description: 'Update an existing regex script in a RisuTanium character, or create a new one when "create" is true. A name that does not exist is refused unless "create" is true.',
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
              description: 'The ID or name of the character. Use an empty string for the currently selected character.',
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
        name: 'risu-set-character-regex-scripts',
      },
      {
        description: 'Delete a regex script from a RisuTanium character.',
        inputSchema: {
          additionalProperties: false,
          properties: {
            id: {
              description: 'The ID or name of the character. Use an empty string for the currently selected character.',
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
        name: 'risu-delete-character-regex-scripts',
      },
      {
        description: 'Get additional assets from a RisuTanium character.',
        inputSchema: {
          properties: {
            id: {
              description: 'The ID or name of the character. Use an empty string for the currently selected character.',
              type: 'string',
            },
          },
          required: ['id'],
          type: 'object',
        },
        name: 'risu-get-character-additional-assets',
      },
      {
        description: 'Get the Lua script from a RisuTanium character trigger.',
        inputSchema: {
          properties: {
            id: {
              description: 'The ID or name of the character. Use an empty string for the currently selected character.',
              type: 'string',
            },
          },
          required: ['id'],
          type: 'object',
        },
        name: 'risu-get-character-lua-script',
      },
      {
        description: 'Update the Lua script of a RisuTanium character. An empty "code" clears the script.',
        inputSchema: {
          additionalProperties: false,
          properties: {
            code: {
              description: 'The new Lua code.',
              type: 'string',
            },
            id: {
              description: 'The ID or name of the character. Use an empty string for the currently selected character.',
              type: 'string',
            },
          },
          required: ['code', 'id'],
          type: 'object',
        },
        name: 'risu-set-character-lua-script',
      },
      {
        description: 'Delete an additional asset from a RisuTanium character. The answer lists the character fields that still refer to it; chat messages are not checked.',
        inputSchema: {
          additionalProperties: false,
          properties: {
            assetName: {
              description: 'The name of the asset to delete.',
              type: 'string',
            },
            id: {
              description: 'The ID or name of the character. Use an empty string for the currently selected character.',
              type: 'string',
            },
            index: {
              description: 'The position of the asset in the list. Required when several assets share the name.',
              type: 'integer',
            },
          },
          required: ['assetName', 'id'],
          type: 'object',
        },
        name: 'risu-delete-character-additional-assets',
      },
      {
        description: 'List all RisuTanium characters.',
        inputSchema: {
          properties: {
            count: {
              default: 100,
              description: 'The maximum number of characters to return.',
              type: 'integer',
            },
            offset: {
              description: 'The number of characters to skip for pagination.',
              type: 'integer',
            },
          },
          required: [],
          type: 'object',
        },
        name: 'risu-list-characters',
      },
    ]
  }

  async handle(toolName: string, args: any, ctx: RisuWriteContext): Promise<RPCToolCallContent[] | null> {
    try {
      switch (toolName) {
        case 'risu-get-character-info':
          return await this.getCharacterInfo(args.id, args.fields, ctx?.subject)
        case 'risu-list-character-lorebooks':
          return await this.getCharacterLorebooks(args.id, args.count, args.offset, ctx?.subject)
        case 'risu-get-character-lorebook':
          return await this.getCharacterLorebook(args.id, args.names, ctx?.subject)
        case 'risu-set-character-info':
          return await this.setCharacterInfo(args, ctx)
        case 'risu-set-character-lorebook':
          return await this.setCharacterLorebook(args, ctx)
        case 'risu-delete-character-lorebook':
          return await this.deleteCharacterLorebook(args, ctx)
        case 'risu-get-character-regex-scripts':
          return await this.getCharacterRegexScripts(args.id, ctx?.subject)
        case 'risu-set-character-regex-scripts':
          return await this.setCharacterRegexScripts(args, ctx)
        case 'risu-delete-character-regex-scripts':
          return await this.deleteCharacterRegexScripts(args, ctx)
        case 'risu-get-character-additional-assets':
          return await this.getCharacterAdditionalAssets(args.id, ctx?.subject)
        case 'risu-get-character-lua-script':
          return await this.getCharacterLuaScript(args.id, ctx?.subject)
        case 'risu-set-character-lua-script':
          return await this.setCharacterLuaScript(args, ctx)
        case 'risu-delete-character-additional-assets':
          return await this.deleteCharacterAdditionalAssets(args, ctx)
        case 'risu-list-characters':
          return await this.listCharacters(args.count, args.offset)
      }
    } catch (error) {
      // An id that names several characters is refused with its candidates, as an answer and not a failure.
      if (error instanceof CharacterMatchError) {
        return reply(`Error: ${error.message}`)
      }
      throw error
    }
    return null
  }

  /**
   * The shared start of every character write, in the order the rules need: validate the arguments (before any
   * lookup, load or mark), find the character, then resolve it again after any cold restore. Nothing is marked
   * for save here except an archive restore, which is itself a write.
   */
  private async prepareWrite(
    tool: string,
    rawArgs: unknown,
    ctx: RisuWriteContext
  ): Promise<{ ok: false, result: RPCToolCallContent[] } | { ok: true, a: WriteArgs, char: character }> {
    const parsed = parseWriteArgs(tool, rawArgs)
    if ('error' in parsed) {
      return { ok: false, result: reply(parsed.error) }
    }
    const a = parsed.args
    const found: character | groupChat = getCharacterForWrite(a.id, ctx)
    if (!found) {
      return { ok: false, result: reply(characterNotFound(a.id)) }
    }
    if (found.type === 'group') {
      return { ok: false, result: reply(GROUP_REFUSAL) }
    }
    const char = await recheckCharacterForWrite(a.id, ctx, found)
    if (!char) {
      return { ok: false, result: reply('Error: The character no longer exists.') }
    }
    return { ok: true, a, char }
  }

  async getCharacterInfo(id: string, fields: string[], subject?: RunSubject): Promise<RPCToolCallContent[]> {
    const char: character | groupChat = await getCharacterForRead(id, subject)
    if (!char) {
      return [
        {
          type: 'text',
          text: `Error: Character with ID ${id} not found.`,
        },
      ]
    }
    if (char.type === 'group') {
      return [
        {
          type: 'text',
          text: `Error: The id pointed to a group chat, not a character.`,
        },
      ]
    }

    let response: Record<string, any> = {}

    const fieldRemap = {
      name: 'name',
      greeting: 'firstMessage',
      description: 'desc',
      id: 'chaId',
      replaceGlobalNote: 'replaceGlobalNote',
      alternateGreetings: 'alternateGreetings',
      backgroundEmbedding: 'backgroundHTML',
    } as const

    for (const field of fields) {
      if (fieldRemap[field as keyof typeof fieldRemap]) {
        const realField = fieldRemap[field as keyof typeof fieldRemap]
        response[field] = char[realField]
      } else {
        return [
          {
            type: 'text',
            text: `Error: Field ${field} does not exist on character ${char.chaId} or it isn't allowed to be accessed.`,
          },
        ]
      }
    }

    return [
      {
        type: 'text',
        text: JSON.stringify(response),
      },
    ]
  }

  async getCharacterLorebooks(id: string, count: number = 100, offset: number = 0, subject?: RunSubject): Promise<RPCToolCallContent[]> {
    const char: character | groupChat = await getCharacterForRead(id, subject)
    if (!char) {
      return [
        {
          type: 'text',
          text: `Error: Character with ID ${id} not found.`,
        },
      ]
    }
    if (char.type === 'group') {
      return [
        {
          type: 'text',
          text: `Error: The id pointed to a group chat, not a character.`,
        },
      ]
    }

    if (count > 100) count = 100
    if (count < 1) count = 1
    if (offset < 0) offset = 0

    const lorebook = char.globalLore.slice(offset, offset + count)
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
  }

  async getCharacterLorebook(id: string, entryNames: string[], subject?: RunSubject): Promise<RPCToolCallContent[]> {
    const char: character | groupChat = await getCharacterForRead(id, subject)
    if (!char) {
      return [
        {
          type: 'text',
          text: `Error: Character with ID ${id} not found.`,
        },
      ]
    }
    if (char.type === 'group') {
      return [
        {
          type: 'text',
          text: `Error: The id pointed to a group chat, not a character.`,
        },
      ]
    }

    const entries = char.globalLore.flatMap((entry, index) => {
      const displayName = entry.comment || 'Unnamed ' + pickHashRand(5515, entry.content)
      return entryNames.includes(displayName) ? [{ entry, index }] : []
    })

    if (entries.length === 0) {
      return [
        {
          type: 'text',
          text: `Error: Lorebook entries with names "${entryNames.join(', ')}" not found.`,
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
  }

  async setCharacterInfo(rawArgs: unknown, ctx: RisuWriteContext): Promise<RPCToolCallContent[]> {
    const prepared = await this.prepareWrite('risu-set-character-info', rawArgs, ctx)
    if ('result' in prepared) {
      return prepared.result
    }
    const { a, char } = prepared
    const problem = bindingProblem(ctx?.writeAuthority, { target: char.chaId || char, entry: null, lowLevelAccess: null })
    if (problem) {
      return reply(problem)
    }

    // Every field was validated up front, so the fields are applied together.
    const data = a.data ?? {}
    noteWrite(ctx, char)
    if (data.name !== undefined) char.name = data.name
    if (data.description !== undefined) char.desc = data.description
    if (data.greeting !== undefined) char.firstMessage = data.greeting
    if (data.replaceGlobalNote !== undefined) char.replaceGlobalNote = data.replaceGlobalNote
    if (data.backgroundEmbedding !== undefined) char.backgroundHTML = data.backgroundEmbedding
    if (data.alternateGreetings !== undefined) char.alternateGreetings = [...data.alternateGreetings]

    return reply(`Successfully updated character ${char.name || char.chaId}`)
  }

  async setCharacterLorebook(rawArgs: unknown, ctx: RisuWriteContext): Promise<RPCToolCallContent[]> {
    const tool = 'risu-set-character-lorebook'
    const prepared = await this.prepareWrite(tool, rawArgs, ctx)
    if ('result' in prepared) {
      return prepared.result
    }
    const { a, char } = prepared
    const name = a.name ?? ''

    const where = locateLore(char.globalLore ?? [], tool, a)
    if ('error' in where) {
      return reply(where.error)
    }
    const problem = bindingProblem(ctx?.writeAuthority, { target: char.chaId || char, entry: where.binding, lowLevelAccess: null })
    if (problem) {
      return reply(problem)
    }

    noteWrite(ctx, char)
    if (!char.globalLore) {
      char.globalLore = []
    }
    applyLoreSet(char.globalLore, where, a)
    if (where.mode === 'create') {
      return reply(`Successfully added lorebook entry "${name}" to character ${char.name || char.chaId}`)
    }
    const list = char.globalLore
    return reply(`Successfully updated lorebook entry "${name}" for character ${char.name || char.chaId}${renamedNote(name, () => loreDisplayName(list[where.index]))}`)
  }

  async deleteCharacterLorebook(rawArgs: unknown, ctx: RisuWriteContext): Promise<RPCToolCallContent[]> {
    const tool = 'risu-delete-character-lorebook'
    const prepared = await this.prepareWrite(tool, rawArgs, ctx)
    if ('result' in prepared) {
      return prepared.result
    }
    const { a, char } = prepared

    const where = locateLore(char.globalLore ?? [], tool, a)
    if ('error' in where || where.mode !== 'existing') {
      return reply('error' in where ? where.error : 'Error: Lorebook entry not found.')
    }
    const problem = bindingProblem(ctx?.writeAuthority, { target: char.chaId || char, entry: where.binding, lowLevelAccess: null })
    if (problem) {
      return reply(problem)
    }

    noteWrite(ctx, char)
    char.globalLore.splice(where.index, 1)

    return reply(`Successfully deleted lorebook entry "${a.name}" from character ${char.name || char.chaId}`)
  }

  async getCharacterRegexScripts(id: string, subject?: RunSubject): Promise<RPCToolCallContent[]> {
    const char: character | groupChat = await getCharacterForRead(id, subject)
    if (!char) {
      return [
        {
          type: 'text',
          text: `Error: Character with ID ${id} not found.`,
        },
      ]
    }
    if (char.type === 'group') {
      return [
        {
          type: 'text',
          text: `Error: The id pointed to a group chat, not a character.`,
        },
      ]
    }

    const organized = (char.customscript || []).map((script, index) => {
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
  }

  async setCharacterRegexScripts(rawArgs: unknown, ctx: RisuWriteContext): Promise<RPCToolCallContent[]> {
    const tool = 'risu-set-character-regex-scripts'
    const prepared = await this.prepareWrite(tool, rawArgs, ctx)
    if ('result' in prepared) {
      return prepared.result
    }
    const { a, char } = prepared
    const name = a.name ?? ''

    const where = locateRegex(char.customscript ?? [], tool, a)
    if ('error' in where) {
      return reply(where.error)
    }
    const problem = bindingProblem(ctx?.writeAuthority, { target: char.chaId || char, entry: where.binding, lowLevelAccess: null })
    if (problem) {
      return reply(problem)
    }

    noteWrite(ctx, char)
    if (!char.customscript) {
      char.customscript = []
    }
    applyRegexSet(char.customscript, where, a)
    if (where.mode === 'create') {
      return reply(`Successfully added regex script "${name}" to character ${char.name || char.chaId}`)
    }
    const list = char.customscript
    return reply(`Successfully updated regex script "${name}" for character ${char.name || char.chaId}${renamedNote(name, () => regexDisplayName(list[where.index]))}`)
  }

  async deleteCharacterRegexScripts(rawArgs: unknown, ctx: RisuWriteContext): Promise<RPCToolCallContent[]> {
    const tool = 'risu-delete-character-regex-scripts'
    const prepared = await this.prepareWrite(tool, rawArgs, ctx)
    if ('result' in prepared) {
      return prepared.result
    }
    const { a, char } = prepared

    const where = locateRegex(char.customscript ?? [], tool, a)
    if ('error' in where || where.mode !== 'existing') {
      return reply('error' in where ? where.error : 'Error: Regex script not found.')
    }
    const problem = bindingProblem(ctx?.writeAuthority, { target: char.chaId || char, entry: where.binding, lowLevelAccess: null })
    if (problem) {
      return reply(problem)
    }

    noteWrite(ctx, char)
    char.customscript.splice(where.index, 1)

    return reply(`Successfully deleted regex script "${a.name}" from character ${char.name || char.chaId}`)
  }

  async getCharacterAdditionalAssets(id: string, subject?: RunSubject): Promise<RPCToolCallContent[]> {
    const char: character | groupChat = await getCharacterForRead(id, subject)
    if (!char) {
      return [
        {
          type: 'text',
          text: `Error: Character with ID ${id} not found.`,
        },
      ]
    }
    if (char.type === 'group') {
      return [
        {
          type: 'text',
          text: `Error: The id pointed to a group chat, not a character.`,
        },
      ]
    }

    const assets = (char.additionalAssets || []).map((asset, index) => ({
      index,
      name: asset[0] || 'Unnamed ' + pickHashRand(5515, asset[1] + asset[2]),
      path: asset[1],
      ext: asset[2],
    }))

    return [
      {
        type: 'text',
        text: JSON.stringify(assets),
      },
    ]
  }

  async deleteCharacterAdditionalAssets(rawArgs: unknown, ctx: RisuWriteContext): Promise<RPCToolCallContent[]> {
    const tool = 'risu-delete-character-additional-assets'
    const prepared = await this.prepareWrite(tool, rawArgs, ctx)
    if ('result' in prepared) {
      return prepared.result
    }
    const { a, char } = prepared
    const assetName = a.assetName ?? ''

    const where = locateAsset(char.additionalAssets ?? [], tool, a)
    if ('error' in where || where.mode !== 'existing') {
      return reply('error' in where ? where.error : 'Error: Additional asset not found.')
    }
    const problem = bindingProblem(ctx?.writeAuthority, { target: char.chaId || char, entry: where.binding, lowLevelAccess: null })
    if (problem) {
      return reply(problem)
    }

    noteWrite(ctx, char)
    char.additionalAssets.splice(where.index, 1)

    // The asset is gone; whatever still names it is the user's to fix, and chat messages are not scanned.
    const note = assetReferenceNote(assetReferences(char, assetName))
    return reply(`Successfully deleted additional asset "${assetName}" from character ${char.name || char.chaId}. ${note}`)
  }

  async getCharacterLuaScript(id: string, subject?: RunSubject): Promise<RPCToolCallContent[]> {
    const char: character | groupChat = await getCharacterForRead(id, subject)
    if (!char) {
      return [
        {
          type: 'text',
          text: `Error: Character with ID ${id} not found.`,
        },
      ]
    }
    if (char.type === 'group') {
      return [
        {
          type: 'text',
          text: `Error: The id pointed to a group chat, not a character.`,
        },
      ]
    }

    const firstTrigger = char.triggerscript?.[0]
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
        text: 'Error: This character does not contain a Lua trigger as the first trigger.',
      },
    ]
  }

  async setCharacterLuaScript(rawArgs: unknown, ctx: RisuWriteContext): Promise<RPCToolCallContent[]> {
    const prepared = await this.prepareWrite('risu-set-character-lua-script', rawArgs, ctx)
    if ('result' in prepared) {
      return prepared.result
    }
    const { a, char } = prepared

    const firstTrigger = char.triggerscript?.[0]
    const first = firstTrigger?.effect?.[0]
    if (first?.type !== 'triggerlua') {
      return reply(CHARACTER_LUA_REFUSAL)
    }
    // The approval showed the lowLevelAccess this Lua runs with; a change since then is refused.
    const problem = bindingProblem(ctx?.writeAuthority, { target: char.chaId || char, entry: null, lowLevelAccess: char.lowLevelAccess === true })
    if (problem) {
      return reply(problem)
    }

    noteWrite(ctx, char)
    first.code = a.code ?? ''
    return reply(`Successfully updated Lua script for character ${char.name || char.chaId}`)
  }

  async listCharacters(count: number = 100, offset: number = 0): Promise<RPCToolCallContent[]> {
    if (count > 100) count = 100
    if (count < 1) count = 1
    if (offset < 0) offset = 0

    const characters = DBState.db.characters.slice(offset, offset + count).map((char) => ({
      id: char.chaId,
      name: char.name || 'Unnamed',
      type: char.type,
    }))

    return [
      {
        type: 'text',
        text: JSON.stringify(characters),
      },
    ]
  }
}
