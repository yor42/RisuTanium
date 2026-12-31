---
name: cbs-common
description: 'Everyday CBS functions (variables, calc, random, text, date, button, last message) with usage, generated from the app. Not for blocks (cbs-basics) or rarer functions (cbs-functions).'
---
# Common CBS functions

The everyday subset of the app's CBS function table. Write a call as `{{name::argument::argument}}`; names ignore case, spaces, underscores and hyphens, and an alias works like the name. Blocks such as #when and #each are in the cbs-basics skill. For any function not listed here, load the cbs-functions skill.

- `{{?}}`: Runs math operations on numbers. Supports +, -, *, /, %, ^ (exponentiation), % (modulo), < (less than), > (greater than), <= (less than or equal), >= (greater than or equal), == (equal), != (not equal), and brackets for grouping. Usage: `{{? 1+2}} → 3, {{? (2*3)+4}} → 10`
- `{{addvar}}`: Adds a numeric value to an existing chat variable. Treats the variable as a number, adds the specified amount, and saves the result. Only executes when runVar is true. Usage: `{{addvar::counter::5}}`
- `{{asset}}`: Displays additional asset A as appropriate element type. Usage: `{{asset::assetName}}`
- `{{button}}`: Creates an HTML button element with specified text and trigger action. When clicked, executes the trigger command. Returns HTML button markup. Usage: `{{button::Click Me::trigger_command}}`
- `{{calc}}`: Evaluates a mathematical expression and returns the result as a string. Supports basic arithmetic operations (+, -, *, /, parentheses). Usage: `{{calc::2+2*3}}`
- `{{char}}` (also `bot`): Returns the name or nickname of the current character/bot. In consistent character mode, returns "botname". For group chats, returns the group name. Usage: `{{char}}`
- `{{chatindex}}` (also `chat_index`): Returns the current message index in the chat as a string. -1 indicates no specific message context. Usage: `{{chatindex}}`
- `{{contains}}`: Checks if a string contains a specific substring anywhere within it. Returns "1" if found, "0" otherwise. Case-sensitive. Usage: `{{contains::Hello World::lo Wo}}`
- `{{date}}` (also `datetimeformat`): Formats the date with a format string. With no arguments it returns the local date as YYYY-M-D. The optional second argument is a unix timestamp in milliseconds ({{unixtime}} returns seconds, so multiply by 1000); 0 or a value that is not a number means now. With "Use legacy CBS parser" on, it is in seconds. Tokens: YYYY YY MMMM MMM MM DDDD DD dddd ddd HH hh mm ss X (unix seconds) x (unix milliseconds) A (AM or PM). With "Use legacy CBS parser" on, each token is read once. The default engine also reads the A in April and August as a token, so MMMM and MMM print AM or PM in place of that letter, as in AMpril. Usage: `{{date::YYYY-MM-DD}} or {{date::YYYY-MM-DD::1640995200000}}`
- `{{equal}}`: Compares two values for exact equality. Returns "1" if values are identical (string comparison), "0" otherwise. Case-sensitive. Usage: `{{equal::value1::value2}}`
- `{{getglobalvar}}`: Gets the value of a global chat variable by name. Global variables are shared across all chats and characters. Returns the text null (not an empty string) when the variable was never set and has no default value. A defined toggle without a value or default returns 0, or an empty string if it is text. Usage: `{{getglobalvar::variableName}}`
- `{{getvar}}`: Gets the value of a persistent chat variable by name. Chat variables are saved with the chat and persist between sessions. Returns the text null (not an empty string) when the variable was never set and has no default value. Usage: `{{getvar::variableName}}`
- `{{lastmessage}}`: Returns the content/data of the last message in the current chat, regardless of role (user/char). Returns empty string if no character selected. Usage: `{{lastmessage}}`
- `{{lastmessageid}}` (also `lastmessageindex`): Returns the index of the last message in the chat as a string (0-based indexing). Returns empty string if no character selected. Usage: `{{lastmessageid}}`
- `{{length}}`: Returns the character length of a string as a number. Counts all characters including spaces and special characters. Usage: `{{length::Hello}} → 5`
- `{{moduleenabled}}` (also `module_enabled`): Checks if a module with the specified namespace is currently enabled/loaded. Returns "1" if found, "0" otherwise. Usage: `{{moduleenabled::mymodule}}`
- `{{random}}`: Returns a random number between 0 and 1 if no arguments. With one argument, returns a random element from the provided array or string split by commas/colons. With multiple arguments, returns a random argument. Usage: `{{random}} or {{random::a,b,c}} → "b"`
- `{{replace}}`: Replaces all occurrences of a substring with a new string. Global replacement - changes every instance found. Case-sensitive. Usage: `{{replace::Hello World::o::0}} → Hell0 W0rld`
- `{{roll}}`: Simulates rolling dice using standard RPG notation (XdY = X dice with Y sides each). Returns sum of all dice rolls. With no arguments, returns 1. Usage: `{{roll::2d6}} → random number 2-12, {{roll::20}} → random number 1-20`
- `{{setdefaultvar}}`: Sets a chat variable to the specified value only if the variable doesn't already exist or is empty. Used for setting default values. Only executes when runVar is true. Usage: `{{setdefaultvar::variableName::defaultValue}}`
- `{{setvar}}`: Sets a persistent chat variable to the specified value. Chat variables are saved with the chat and persist between sessions. Only executes when runVar is true. Usage: `{{setvar::variableName::value}}`
- `{{trigger_id}}` (also `triggerid`): Returns the ID value from the risu-id attribute of the clicked element that triggered the manual trigger. Returns "null" if no ID was provided. Usage: `{{trigger_id}}`
- `{{trim}}`: Removes leading and trailing whitespace from a string. Does not affect whitespace in the middle of the string. Usage: `{{trim:: hello world }} → hello world`
- `{{unixtime}}`: Returns the current unix timestamp in seconds as a string. Useful for time-based calculations and logging. Usage: `{{unixtime}}`
- `{{user}}`: Returns the current user's name as set in user settings. In consistent character mode, returns "username". Usage: `{{user}}`
