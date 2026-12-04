"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Repository = void 0;
const model_1 = require("./model");
class Repository {
    area;
    queue = Promise.resolve();
    constructor(area) {
        this.area = area;
    }
    async read() {
        await this.queue;
        return this.load();
    }
    write(mutation, url) {
        const result = this.queue.then(async () => {
            const state = (0, model_1.applyMutation)(await this.load(), mutation, url);
            if (mutation.action === 'reset')
                await this.area.remove(model_1.STORAGE_KEY);
            else
                await this.area.set({ [model_1.STORAGE_KEY]: state });
            return state;
        });
        this.queue = result.then(() => undefined, () => undefined);
        return result;
    }
    async load() {
        return (0, model_1.parseState)((await this.area.get(model_1.STORAGE_KEY))[model_1.STORAGE_KEY]);
    }
}
exports.Repository = Repository;
