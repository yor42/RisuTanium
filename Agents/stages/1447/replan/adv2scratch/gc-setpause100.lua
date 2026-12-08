local MiB = 1024 * 1024
local function work()
  local budget = 10 * MiB
  local stages = {}
  local size = 4096
  local k = 0
  while size <= 4 * MiB do
    k = k + 1
    for j = 1, #stages do
      local st = stages[j]
      local step = size // st.size
      for i = 1, st.n do if (i % step) ~= 0 then st.t[i] = nil end end
    end
    local n = budget // size
    local t = {}
    for i = 1, n do t[i] = string.rep(string.char(64 + k), size - 64) end
    stages[#stages + 1] = { size = size, n = n, t = t }
    size = size * 2
  end
  return k
end
collectgarbage('setpause', 100)
local ok, e = pcall(work)
local before = collectgarbage('count') / 1024
collectgarbage() collectgarbage()
local after = collectgarbage('count') / 1024
return string.format('ok=%s err=%s countAtFailure=%.1f MiB liveAfterFullGC=%.1f MiB', tostring(ok), tostring(e), before, after)
