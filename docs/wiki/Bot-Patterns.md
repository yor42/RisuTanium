# Bot Patterns

This page shows how to make a chat message interactive. It covers buttons, forms, Lua handlers that keep state in chat variables, and a status window that shows those variables. It links to the pages that explain each part in full.

## Where buttons and forms work

- Buttons and forms work in the chat messages of a single character. They work in both chat layouts.
- In a group chat they do nothing.
- In background HTML, and in the background HTML of a module, they do nothing.

The sanitizer keeps `form`, `input`, `select`, `textarea` and `button`. It removes `on...` handler attributes, `javascript:` actions and `script` tags. A button or form does something only through `risu-btn`, `risu-trigger` or `risu-form`. A form submit never navigates the page, with or without `risu-form`.

## Buttons

```html
<button risu-btn="heal">Heal</button>
```

A click calls the Lua function `onButtonClick(id, data)`. `data` is the text of `risu-btn`, here `heal`. The call goes to every Lua trigger script of the character and of the enabled modules.

If one element has both `risu-trigger` and `risu-btn`, `risu-trigger` wins. For `risu-trigger` and `{{button::Label::Name}}`, see [[Trigger Script]].

You can also add `risu-id="..."` to a `risu-trigger` element. The code that runs for that click can read it with `{{trigger_id}}`. A `risu-btn` handler does not get it.

## Forms

```html
<form risu-form="profile">
  <input name="name">
  <button type="submit">Save</button>
</form>
```

A submit calls the Lua function `onFormSubmit(id, formKey, metaJson)`.

- `formKey` is the value of `risu-form`, here `profile`.
- `metaJson` is JSON text shaped like `{"data":{"name":"Ann"}}`.
- If a field name appears more than once, its value is a list.
- A control without a `name` is left out.
- The button that sent the form is included with its own `name` and `value`, if it has them.

Decode the text with `json.decode`. It is available in your Lua code without a `require`.

## Chat variables as shared state

A chat variable is the easiest way to keep state between clicks. `setChatVar(id, key, value)` writes the same variable that `{{getvar::key}}` reads in the chat. `getChatVar(id, key)` reads it. A variable that was never set reads as the text `null`, unless the character or the template gives it a default value. So `tonumber(getChatVar(id, 'hp'))` gives nothing for an unset variable, and `or 0` covers that.

This example heals on a button click and stores a form:

```lua
function onButtonClick(id, data)
  if data == 'heal' then
    local hp = tonumber(getChatVar(id, 'hp')) or 0
    setChatVar(id, 'hp', tostring(hp + 1))
    reloadDisplay(id)
  end
end

function onFormSubmit(id, formKey, metaJson)
  if formKey ~= 'profile' then return end
  local meta = json.decode(metaJson)
  setChatVar(id, 'player_name', meta.data.name)
  local pick = meta.data.pick
  if type(pick) == 'string' then pick = { pick } end
  if type(pick) == 'table' then
    setChatVar(id, 'picks', table.concat(pick, ','))
  end
  reloadDisplay(id)
end
```

When only one box of a group is ticked, its value arrives as text, not a list, so the example wraps it in a list first.

After a handler runs, the app draws the clicked message again from its stored text, when at least one Lua trigger script ran. A value that someone typed into a form but did not send is lost. For the Lua side, see [[Lua Scripting]] and [[Lua API Reference]].

## A status window

A status window is a Modify Display regex that swaps a marker for HTML. For example:

- IN: `\[status\]`
- OUT: `<div class="status-box">{{getvar::hp}} HP</div>`

The model writes the literal text `[status]`. The chat shows the box. See [[Regex Script]] for the worked example.

The app reuses a display result for a message that is already on screen. It does so while the message text, the script text and the message position stay the same. The variable inside OUT is not part of that check. So after a variable changes, an old message can keep showing the old value. Call `reloadDisplay(id)` from Lua after you change a variable that the display shows. The examples above do this.

## Dropping old status blocks from the request

Status blocks in old messages cost tokens on every send. To keep a block only in the newest messages, use a Modify Request Data script. The recipe is in [[Regex Script]], under "Recipe: keep a status block only in recent messages".

## Styling

Style your HTML with a `<style>` element. [[HTML Syntaxes]] covers the details. In short:

- Only a `<style>` tag with no attributes is scoped to the message.
- Class names in the HTML and in the CSS both get the prefix `x-risu-`.
- Every selector gets `.chattext` put in front of it. So rules for `body` or `:root` style nothing.
- CBS inside the style block is evaluated first.
- If the CSS cannot be parsed, the whole style block is dropped.

Two more limits: an `iframe` works only for `https://www.youtube.com/embed/` addresses, and a link `href` works only for `http` and `https`. Any other `href` is emptied.

## What is not available

- There is no side panel that a character author can fill with their own HTML.
- The additional screen of a character is an image area.
