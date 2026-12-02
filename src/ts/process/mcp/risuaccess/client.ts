import { MCPClientLike } from '../internalmcp'
import type { MCPTool, MCPToolHandler, RPCToolCallContent } from '../mcplib'
import { NOT_APPROVED, RISUACCESS_WRITE_TOOLS, takeWriteAuthority, TARGET_CHANGED, type RisuWriteContext } from './approvalBinding'
import { CharacterHandler } from './characters'
import { ChatHandler } from './chats'
import { ModuleHandler } from './modules'
import { checkArgsObject } from './writeRules'
import { markCharacterForSave } from '../../../storage/characterSaveMarks'
import type { RunSubject } from '../../chatOrigin'
import { beginBusy } from '../../memory/busyActions'

export class RisuAccessClient extends MCPClientLike {
  private handlers: MCPToolHandler[]

  constructor() {
    const additionalServerInfo = `
<About RisuTanium Features>
Characters are the AI personas that RisuTanium users chat with. Fields:
- 'name': The name of the character.
- 'greeting': The greeting message of the character. This is the first message that the character will send when the chat starts.
- 'description': The description of the character. This is used to describe the character in the chat.
- 'replaceGlobalNote': A note used to provide instructions to AI models (but not you).
- 'alternateGreetings': An array of alternate greetings that the character can use.
- 'backgroundEmbedding': See below.

Modules are independant packages of lorebooks and scripts. Fields:
- 'name': The name of the module.
- 'description': The description.
- 'regex': Array of regex scripts.
- 'trigger': Array of trigger scripts.
- 'backgroundEmbedding': See below.
- 'mcp': Optional MCP server URL.
- 'lowLevelAccess': Must be true to allow LLM or network requests in Lua scripts. Read-only: no tool can change it; the user changes it in the module settings.
- 'customModuleToggle': User settings configuration, simply called "toggles". Format: key=label=type=options=default
  - Types:
    - (omit): Checkbox, '0'|'1'.
    - select: Dropdown. Index of the selected option.
    - text: Text input. User typed text.
    - group, groupEnd: Collapsible group start and end. Keyless.
    - divider. Keyless.
  - default (optional 5th field): exactly '1' starts a checkbox on; for select, the exact text of the option to start on. Any other value, and a 5th field on other types, is ignored. The upstream app ignores defaults.
  - Examples:
    - booleanValue=Check Me
    - selectValue=Select Me=select=opt1,opt2,opt3
    - textValue=Type Me=text
    - startsOn=Start On===1
    - startsAngry=Mood=select=calm,angry=angry
    - =Collapsible Group=groupStart
    - =Optional Label=divider
    - ==groupEnd

Regex Scripts are used to replace text in the chat based on regex patterns. Fields:
- 'type': The type of the script. One of:
  - 'editinput': Modifies the user's input text.
  - 'editoutput': Modifies the character's output text.
  - 'editprocess': Modifies the text before sending the HTTP request.
  - 'editdisplay': Modifies the text before displaying it in the chat.
  - 'edittrans': Modifies the text after translation.
  - 'disabled': The script is switched off and runs nowhere.
- 'in': The regex pattern to match, without the leading and trailing slashes and flags. Should be a valid ECMAScript regex.
- 'out': The replacement text for the matches. It can use $1, $2, or $<name> (for named capture groups) to refer to the captured groups.
  - Note: It can accept Markdown and HTML, even <style> tags which will be prepended and deduplicated. One can use regex scripts for decoration with 'editdisplay' type. Same restriction as backgroundEmbedding applies; see below.
- 'flag': The regex flags to use. Should be valid ECMAScript regex flags, like 'g', 'i', 'm', etc. Multiple flags can also be used like 'gi' or 'gm'.
- 'ableFlag': A boolean value indicating whether the flag settings are enabled. If false, the script will use default flags of 'g'.
- 'comment': The name of the script. This is used to identify the script in the list.

Lorebooks are texts containing various information about the character with conditional activation based on chat history. Fields:
- 'alwaysActive': A boolean value indicating whether the entry is always active. If true, the entry will be included even if all of its keys are not in the chat history.
- 'key': The key that will activate this lorebook. Multiple keys can be specified separated by commas. If one of the keys is in the chat history, the entry will be included in the next prompt.
- 'content': The content of the entry.
- 'name': The name of the lorebook. Used for identifying the entry in the list.

Lorebook entries, regex scripts and additional assets are addressed by 'name'. A name that does not exist is refused: pass 'create: true' to add a new entry, which is refused when the name already exists. When several entries share a name the call is refused: pass 'index' (the position the list tools report) to pick one. Every call is checked as a whole before anything is written, and unknown or mistyped arguments are refused.

backgroundEmbedding is an HTML string mainly for custom styling. It can, and mostly include <style> tags with CSS. Note that all selectors will be prefixed with '.chattext ' so they cannot escape the chat boundary - No html, body, :root access.
`
    super('internal:risuai')
    this.serverInfo.serverInfo.name = 'Risuai Access MCP'
    this.serverInfo.serverInfo.version = '1.0.0'
    this.serverInfo.instructions =
      "Risuai Access MCP provides access to RisuTanium's features and tools, which is the software currently running on. Use the available tools to interact with RisuTanium's functionalities." +
      additionalServerInfo

    this.handlers = [new CharacterHandler(), new ChatHandler(), new ModuleHandler()]
  }

  async getToolList(): Promise<MCPTool[]> {
    let tools: MCPTool[] = []
    for (const handler of this.handlers) {
      tools = tools.concat(handler.getTools())
    }
    return tools
  }

  /** Takes the write authority of `args` into `ctx`; the refusal text when there is none or it no longer fits. */
  private takeAuthority(toolName: string, args: unknown, ctx: RisuWriteContext): string | null {
    const notObject = checkArgsObject(args)
    if (notObject) {
      return notObject
    }
    const authority = takeWriteAuthority(args)
    if (!authority) {
      return NOT_APPROVED
    }
    if (authority.kind === 'approved') {
      if (authority.binding.tool !== toolName) {
        return NOT_APPROVED
      }
      let current: string
      try {
        current = JSON.stringify(args)
      } catch {
        return TARGET_CHANGED
      }
      if (current !== authority.binding.argsJson) {
        return TARGET_CHANGED
      }
    }
    ctx.writeAuthority = authority
    return null
  }

  async callTool(toolName: string, args: any, callCtx?: { subject?: RunSubject }): Promise<RPCToolCallContent[]> {
    // Fork-specific internal API (CHORE-01): per-call context,
    // not a module-level one, so overlapping calls touching different
    // characters can't clear each other's marks. Marking must happen AFTER
    // the handler settles (success or throw), not before the mutation: a
    // handler can await a cold-stub load before it writes, so a save could
    // otherwise encode the pre-mutation state and the trim would then drop
    // the id. The user's approval is asked by the gate in callMCPTool before
    // this method runs, so no handler prompts and the busy span covers only
    // the write.
    const ctx: RisuWriteContext = { touched: new Set(), subject: callCtx?.subject }
    // The one production entry to the 13 mutating tools: without an approval record for this very arguments
    // object, or the Playground's user-call mark, nothing runs. The arguments are compared with the approved
    // ones right here, before any await, so the handler validates exactly what was approved.
    if (RISUACCESS_WRITE_TOOLS.has(toolName)) {
      const refusal = this.takeAuthority(toolName, args, ctx)
      if (refusal) {
        return [{ type: 'text', text: refusal }]
      }
    }
    const busy = beginBusy('mcpWrite')
    try {
      for (const handler of this.handlers) {
        const result = await handler.handle(toolName, args, ctx)
        if (result) {
          return result
        }
      }
    } catch (error) {
      return [
        {
          type: 'text',
          text: `Error: ${error.message}`,
        },
      ]
    } finally {
      for (const chaId of ctx.touched) {
        markCharacterForSave(chaId)
      }
      busy.end()
    }

    return [
      {
        type: 'text',
        text: `Tool ${toolName} not found.`,
      },
    ]
  }
}
