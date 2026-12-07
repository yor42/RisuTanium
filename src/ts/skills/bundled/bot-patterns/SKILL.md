---
name: bot-patterns
description: 'Interactive chat HTML: risu-btn buttons, risu-form forms, Lua handlers, status windows, dropping old blocks from the request. Not for general CSS or theming, CBS syntax or group chats.'
---
# Interactive chat patterns

## Where buttons and forms work

- In a chat message of a single character, in both chat layouts.
- In a group chat they do nothing.
- In background HTML, or the background HTML of a module, they do nothing.

## What the HTML keeps

The sanitizer keeps `form`, `input`, `select`, `textarea` and `button`. It removes `on...` handler attributes, `javascript:` actions and `script`. Interaction goes only through `risu-btn`, `risu-trigger` and `risu-form`. A submit never navigates the page, with or without `risu-form`.

## Buttons

`<button risu-btn="heal">Heal</button>` calls the Lua function `onButtonClick(id, "heal")`. It runs once in every Lua trigger script of the character and of the enabled modules. If an element has both `risu-trigger` and `risu-btn`, `risu-trigger` wins.

`risu-trigger` and `{{button::Label::Name}}` are in the triggers-and-scripts skill. For a `risu-trigger` element, `{{trigger_id}}` reads the element's `risu-id` in the code that click runs. A `risu-btn` Lua handler does not get it.

## Forms

`<form risu-form="profile">` calls `onFormSubmit(id, formKey, metaJson)`.

- `formKey` is the `risu-form` value.
- `metaJson` is JSON text like `{"data":{"field":"value"}}`.
- A field name used more than once gives a list.
- Controls without a name are left out. The submit button's own name and value are included when it has a name.
- Decode it with the global `json.decode`. Receiving the event needs no Low Level Access.

## Handlers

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

Markup for them: `<button risu-btn="heal">Heal</button>` and `<form risu-form="profile"><input name="name"><button type="submit">Save</button></form>`.

An unset `getChatVar` returns the text "null", unless the character or the template gives that variable a default. A single ticked box arrives as text, not a list, so the example wraps it first. `tonumber("null")` is nil, so `or 0` covers it.

## State and redraw

Chat variables are the shared state. Lua `setChatVar(id, key, value)` writes the same variable that `{{getvar::key}}` reads.

After the handler returns, the clicked message is drawn again from its stored text when at least one Lua trigger script ran. Values a user typed into a form but did not send are lost.

## Status window

Make a Modify Display regex script with IN `\[status\]` and OUT `<div class="status-box">{{getvar::hp}} HP</div>`. The model writes the literal [status] in its reply.

A shown message can keep an old value. A display result is reused while the message text, the script text and the message index stay the same. The variable inside OUT is not part of that check. After a variable changes, an already shown message keeps the old value.

Call Lua `reloadDisplay(id)` after changing a variable the display shows. It clears the stored display results, so the messages are drawn again with the new value.

## Styling

- Only an exact `<style>` tag with no attributes is scoped.
- Class names in the HTML and in the CSS both get the `x-risu-` prefix.
- Every selector gets `.chattext ` in front, so `body` or `:root` rules style nothing.
- CBS inside the style block is parsed first. A CSS parse error drops the whole style.

## Other limits

- An `iframe` is allowed only from `https://www.youtube.com/embed/`.
- An `href` must be http or https. Anything else is emptied.

## Related

Dropping old status blocks from the request is in the regex-scripts skill. Lua entry points and their traps are in the lua-api skill. No author side panel exists.
