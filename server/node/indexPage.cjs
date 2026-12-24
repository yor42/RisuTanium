// Marks the served app page as running on the Node server. The flag script goes first
// inside <head>, so it runs before the app's own module script. The input is the built
// index.html; a page without a <head> tag is refused rather than served unmarked.
function injectNodeFlag(html) {
    const head = /<head(\s[^>]*)?>/i;
    if (!head.test(html)) {
        throw new Error('index.html has no <head> tag');
    }
    return html.replace(head, (tag) => `${tag}<script>globalThis.__NODE__ = true</script>`);
}

module.exports = { injectNodeFlag };
