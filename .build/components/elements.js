"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.node = node;
exports.icon = icon;
exports.button = button;
function node(tag, className = '', text) {
    const element = document.createElement(tag);
    if (className)
        element.className = className;
    if (text !== undefined)
        element.textContent = text;
    return element;
}
const ICONS = {
    brand: 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M9 4v16 M12.5 9h4 M12.5 13h4',
    search: 'M21 21l-4.1-4.1 M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0z',
    close: 'M6 6l12 12 M18 6L6 18',
    collapse: 'M5 5h14v14H5z M14 5v14 M9 9l2.5 3L9 15',
    top: 'M12 20V8 M6 14l6-6 6 6 M5 4h14',
    star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z',
    folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    refresh: 'M20 7v5h-5 M4 17v-5h5 M6 8a7 7 0 0 1 12-1l2 5 M4 12l2 5a7 7 0 0 0 12-1',
    more: 'M5 12h.01 M12 12h.01 M19 12h.01',
    plus: 'M12 5v14 M5 12h14',
    back: 'M19 12H5 M11 6l-6 6 6 6',
    external: 'M13 5h6v6 M19 5l-8 8 M10 5H5v14h14v-5',
    down: 'M6 9l6 6 6-6',
    shield: 'M12 3 4 6v5c0 4.4 3.2 7.8 8 10 4.8-2.2 8-5.6 8-10V6z M9 12l2 2 4-4',
    edit: 'M4 20h4L20 8l-4-4L4 16z M14 6l4 4',
    trash: 'M4 6h16 M9 6V3h6v3 M6 6l1 14h10l1-14 M10 10v6 M14 10v6',
    anchor: 'M12 7v14 M9 4a3 3 0 1 0 6 0 3 3 0 1 0-6 0z M4 13H2v3 M20 13h2v3 M2 13c1 5 5 8 10 8s9-3 10-8 M8 10h8',
    text: 'M4 5h16 M4 10h16 M4 15h12 M4 20h8',
    code: 'm8 6-6 6 6 6 m8-12 6 6-6 6 M14 5l-4 14',
    table: 'M3 5h18v14H3z M3 10h18 M3 15h18 M9 10v9 M15 10v9',
    diagram: 'M9 3h6v5H9z M3 16h6v5H3z M15 16h6v5h-6z M12 8v4 M6 16v-4h12v4',
    chart: 'M4 3v17h17 M8 16v-4 M13 16V8 M18 16V5',
    image: 'M3 4h18v16H3z M3 16l5-5 5 5 3-3 5 4 M16 8h.02',
    list: 'M8 6h12 M8 12h12 M8 18h12 M4 6h.01 M4 12h.01 M4 18h.01',
    target: 'M8 3H3v5 M16 3h5v5 M3 16v5h5 M21 16v5h-5 M12 8v8 M8 12h8',
};
function icon(name) {
    const namespace = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(namespace, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = document.createElementNS(namespace, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
}
function button(text, handler, options = {}) {
    const element = node('button', options.className ?? (options.iconOnly ? 'icon-button' : 'button'));
    element.type = 'button';
    if (options.icon)
        element.append(icon(options.icon));
    if (options.iconOnly) {
        element.setAttribute('aria-label', text);
        element.title = text;
    }
    else
        element.append(text);
    if (options.focus)
        element.dataset.focus = options.focus;
    element.addEventListener('click', (event) => {
        if (event.isTrusted)
            handler();
    });
    return element;
}
