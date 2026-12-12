// DV-f3 polls (cheap): the recorder's progress as one JSON string. No CFG.
const R = window.__f3;
return JSON.stringify(R ? { done: R.done, vis: document.visibilityState, posts: R.posts.length, acks: R.acks.length, commits: R.commits.length, answered: R.answered.length, at: Date.now() } : { noRecorder: true });
