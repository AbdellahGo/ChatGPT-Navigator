"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_PROMPT_CHARS = exports.MAX_HISTORY_BYTES = void 0;
exports.parsePage = parsePage;
exports.readPage = readPage;
exports.mergePage = mergePage;
// Adapted from the fetch observation and active-branch extraction in
// ChatGPT Conversation Navigator for Firefox 1.3.0 by Shubham Saini (MIT).
// See THIRD_PARTY_NOTICES.txt.
const validation_1 = require("../security/validation");
exports.MAX_HISTORY_BYTES = 16 * 1024 * 1024;
exports.MAX_PROMPT_CHARS = 100_000;
function parsePage(value) {
    if (!(0, validation_1.record)(value))
        return;
    const prompts = new Map();
    const add = (message) => {
        if (!(0, validation_1.record)(message) || !(0, validation_1.record)(message.author) || message.author.role !== 'user' ||
            !(0, validation_1.isIdentifier)(message.id) || ((0, validation_1.record)(message.metadata) && message.metadata.is_visually_hidden_from_conversation) ||
            (message.recipient !== undefined && message.recipient !== 'all'))
            return;
        const content = message.content;
        const parts = (0, validation_1.record)(content) && Array.isArray(content.parts) ? content.parts : [];
        const text = parts.filter((part) => typeof part === 'string').join('\n').slice(0, exports.MAX_PROMPT_CHARS);
        prompts.set(message.id, { id: message.id, text });
    };
    if (Array.isArray(value.messages) && value.messages.length <= 20_000) {
        for (const message of value.messages)
            add(message);
        const older = (0, validation_1.record)(value.page_info) && typeof value.page_info.has_previous_page === 'boolean'
            ? value.page_info.has_previous_page : undefined;
        return { prompts: [...prompts.values()], ...(older !== undefined ? { older } : {}), replaces: false };
    }
    if (!(0, validation_1.record)(value.mapping) || !(0, validation_1.isIdentifier)(value.current_node))
        return;
    const branch = [];
    const visited = new Set();
    for (let id = value.current_node; id != null;) {
        if (!(0, validation_1.isIdentifier)(id) || visited.has(id) || visited.size >= 20_000)
            return;
        const node = Object.hasOwn(value.mapping, id) ? value.mapping[id] : undefined;
        if (!(0, validation_1.record)(node))
            return;
        visited.add(id);
        branch.push(node.message);
        id = node.parent;
    }
    for (const message of branch.reverse())
        add(message);
    return { prompts: [...prompts.values()], older: false, replaces: true };
}
async function readPage(response) {
    if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('json'))
        return;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const chunks = [];
    let bytes = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done)
                return parsePage(JSON.parse(chunks.join('') + decoder.decode()));
            bytes += value.byteLength;
            if (bytes > exports.MAX_HISTORY_BYTES)
                return;
            chunks.push(decoder.decode(value, { stream: true }));
        }
    }
    finally {
        void reader.cancel().catch(() => undefined);
    }
}
function mergePage(prior, page, initial) {
    const prompts = new Map();
    const ordered = initial || page.replaces ? page.prompts : [...page.prompts, ...prior.prompts];
    let textChars = 0;
    for (const prompt of ordered) {
        if (prompts.has(prompt.id))
            continue;
        textChars += prompt.text.length;
        if (prompts.size >= 8_000 || textChars > 1_000_000)
            return { prompts: [...prompts.values()], complete: false, limited: true };
        prompts.set(prompt.id, prompt);
    }
    const limited = !initial && !page.replaces && prior.limited === true;
    return { prompts: [...prompts.values()], limited,
        complete: !limited && (page.older === false || (!initial && !page.replaces && prior.complete)) };
}
