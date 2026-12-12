JSON.stringify({vis:document.visibilityState,stats:__risuStageBench.store2PutStats(),text:document.body.innerText.replace(/\n+/g,"|").slice(0,300)})
