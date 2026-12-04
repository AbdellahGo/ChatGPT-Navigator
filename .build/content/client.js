"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.request = request;
exports.savedState = savedState;
exports.changeSaved = changeSaved;
exports.pendingMessage = pendingMessage;
exports.openConversation = openConversation;
const protocol_1 = require("../security/protocol");
const validation_1 = require("../security/validation");
const anchors_1 = require("../security/anchors");
const model_1 = require("../storage/model");
async function request(payload) {
    const response = await chrome.runtime.sendMessage({ ...payload, channel: protocol_1.CHANNEL });
    if (!(0, validation_1.record)(response) || response.ok !== true)
        throw new Error('Navigator request failed');
    return response.value;
}
function state(value) {
    if (!(0, validation_1.record)(value) || value.version !== 2)
        throw new Error('Invalid storage response');
    return (0, model_1.parseState)(value);
}
async function savedState() {
    return state(await request({ action: 'read' }));
}
async function changeSaved(mutation) {
    return state(await request(mutation));
}
async function pendingMessage() {
    const value = await request({ action: 'pending' });
    return value === 'unavailable' || (0, anchors_1.isSavedKey)(value) ? value : undefined;
}
async function openConversation(key) {
    await request({ action: 'open', key });
}
