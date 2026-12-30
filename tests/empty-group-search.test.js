'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

function sourceFunction(source, name) {
    const start = new RegExp('^([ \\t]*)function ' + name + '\\(', 'm').exec(source);
    assert.ok(start, 'Missing function ' + name);
    const tail = source.slice(start.index);
    const end = new RegExp('\\n' + start[1] + '}(?=\\r?\\n|$)').exec(tail);
    assert.ok(end, 'Missing end of ' + name);
    return tail.slice(0, end.index + end[0].length);
}

// Groups "Acme Empty" and "Other Empty" have no devices, "Acme Full" has one.
function page(template, overrides = {}) {
    const source = fs.readFileSync(path.join(__dirname, '../views/' + template + '.handlebars'), 'utf8');
    const input = { value: '' };
    const context = vm.createContext({
        Q: () => input, features2: 0x10000000, serverinfo: {}, devicePagingState: null, deviceServerFilter: '',
        meshes: { a: { _id: 'a', name: 'Acme Empty' }, b: { _id: 'b', name: 'Acme Full' }, c: { _id: 'c', name: 'Other Empty' } },
        nodes: [{ _id: 'n', name: 'pc1', meshid: 'b' }], ...overrides
    });
    for (const name of ['doesMeshMatchFilter', 'doesMeshMatchSearch', 'getEmptyMeshesToDisplay', 'isDeviceSearchPartial']) {
        vm.runInContext(sourceFunction(source, name), context);
    }
    return {
        find: (search, displayed = {}) => { input.value = search; return Array.from(context.getEmptyMeshesToDisplay(displayed), m => m.name); },
        partial: search => { input.value = search; return context.isDeviceSearchPartial(); }
    };
}

for (const template of ['default', 'default3', 'default-mobile']) {
    test(template + ': empty groups are found by name', () => {
        const p = page(template);
        for (const search of ['acme', ' ACME ', 'g:acme', 'group:acme', 'pc1,g:acme']) { assert.deepEqual(p.find(search), ['Acme Empty'], search); }
        assert.deepEqual(p.find('!g:acme'), ['Other Empty']);
        assert.deepEqual(p.find('nothing'), []);
    });

    test(template + ': a blank search still lists every group that is not displayed', () => {
        assert.deepEqual(page(template).find('', { b: 1 }), ['Acme Empty', 'Other Empty']);
    });

    test(template + ': device property searches do not list empty groups', () => {
        const p = page(template);
        for (const search of ['os:acme', '!os:acme', 'u:acme', 'tag:', 'wsc:ok', '*', '!*', ',']) { assert.deepEqual(p.find(search), [], search); }
    });

    test(template + ': plain text ignores group names when that option is off', () => {
        const p = page(template, { features2: 0 });
        assert.deepEqual(p.find('acme'), []);
        assert.deepEqual(p.find('g:acme'), ['Acme Empty']);
    });

    test(template + ': a server filtered or paged list is not reported as an empty group', () => {
        assert.equal(page(template).partial('acme'), false);
        assert.equal(page(template, { serverinfo: { maxdeviceview: 10 }, deviceServerFilter: 'acme' }).partial('acme'), true);
        const paged = page(template, { devicePagingState: { total: 20, limit: 10 } });
        assert.equal(paged.partial('g:acme'), true);
        assert.equal(paged.partial(''), false);
    });
}

for (const template of ['default', 'default3']) {
    test(template + ': and/or operators apply to empty groups', () => {
        const p = page(template);
        assert.deepEqual(p.find('g:acme and g:empty'), ['Acme Empty']);
        assert.deepEqual(p.find('g:acme and os:win'), []);
        assert.deepEqual(p.find('g:acme or g:other'), ['Acme Empty', 'Other Empty']);
    });
}
