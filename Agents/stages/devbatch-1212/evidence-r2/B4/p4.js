JSON.stringify([...document.querySelectorAll("button")].filter(e=>/^(Roleplay|Hybrid|Utility)/.test(e.textContent.trim())).map(e=>e.outerHTML.slice(0,400)))
