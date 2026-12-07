"use strict";

// Tests for the faster isUniqueArray (@datanimbus/z-schema-fixed, GHSA-mcqj-j2jp-6gph).
// The reference below is the original pairwise algorithm of z-schema 6.0.2. The new code must give the same answer and the same
// pair of indexes for every array.

var Utils = require("../../src/Utils");
var ZSchema = require("../../src/ZSchema");

var reference = function (arr, indexes) {
    var i, j, l = arr.length;
    for (i = 0; i < l; i++) {
        for (j = i + 1; j < l; j++) {
            if (Utils.areEqual(arr[i], arr[j])) {
                if (indexes) { indexes.push(i, j); }
                return false;
            }
        }
    }
    return true;
};

var seed = 12345;
var random = function () {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
};
var pick = function (list) { return list[Math.floor(random() * list.length)]; };

var randomValue = function (depth) {
    var kind = Math.floor(random() * (depth > 2 ? 6 : 9)), n, o, i;
    switch (kind) {
        case 0: return null;
        case 1: return pick([true, false]);
        case 2: return pick([0, 1, 2, -1, 1.5, 2.5, 1e21]);
        case 3: return pick(["", "a", "b", "1", "true", "A"]);
        case 4: return pick([0, -0, "0", false]);
        case 5: return undefined;
        case 6: case 7:
            n = Math.floor(random() * 4);
            o = [];
            for (i = 0; i < n; i++) { o.push(randomValue(depth + 1)); }
            return o;
        default:
            n = Math.floor(random() * 4);
            o = {};
            for (i = 0; i < n; i++) { o[pick(["a", "b", "c", "1"])] = randomValue(depth + 1); }
            return o;
    }
};

// a deep copy that keeps undefined values and writes the object keys in the opposite order
var cloneReordered = function (value) {
    var out, keys, i;
    if (Array.isArray(value)) {
        return value.map(cloneReordered);
    }
    if (value !== null && typeof value === "object") {
        out = {};
        keys = Object.keys(value).reverse();
        for (i = 0; i < keys.length; i++) { out[keys[i]] = cloneReordered(value[keys[i]]); }
        return out;
    }
    return value;
};

describe("isUniqueArray", function () {

    it("gives the same result and the same pair of indexes as the original algorithm on 20000 random arrays", function () {
        var run, arr, n, i, a, b, ra, rb, different = 0, duplicates = 0;
        for (run = 0; run < 20000; run++) {
            n = Math.floor(random() * 9);
            arr = [];
            for (i = 0; i < n; i++) { arr.push(randomValue(0)); }
            // make duplicates likely: sometimes copy an item, sometimes copy it with the object keys in another order
            if (n > 1 && random() < 0.5) {
                arr[Math.floor(random() * n)] = cloneReordered(arr[Math.floor(random() * n)]);
            }
            a = []; b = [];
            ra = reference(arr, a);
            rb = Utils.isUniqueArray(arr, b);
            if (ra !== rb || a.join() !== b.join()) { different++; }
            if (!ra) { duplicates++; }
        }
        expect(different).toBe(0);
        expect(duplicates).toBeGreaterThan(500); // the generator does produce duplicates
    });

    it("treats values of different types as different", function () {
        expect(Utils.isUniqueArray([1, "1", true, null, undefined, [], {}, "", 0, false])).toBe(true);
    });

    it("ignores object key order but not array order", function () {
        var idx = [];
        expect(Utils.isUniqueArray([{ a: 1, b: 2 }, { b: 2, a: 1 }], idx)).toBe(false);
        expect(idx).toEqual([0, 1]);
        expect(Utils.isUniqueArray([[1, 2], [2, 1]])).toBe(true);
    });

    it("compares nested values and numbers by value", function () {
        expect(Utils.isUniqueArray([{ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] }])).toBe(true);
        expect(Utils.isUniqueArray([{ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }])).toBe(false);
        expect(Utils.isUniqueArray([0, -0])).toBe(false);
        expect(Utils.isUniqueArray([1, 1.0])).toBe(false);
        expect(Utils.isUniqueArray([NaN, NaN])).toBe(reference([NaN, NaN]));
    });

    it("reports the first pair the original algorithm would report", function () {
        var idx = [];
        Utils.isUniqueArray([{ x: 1 }, { x: 2 }, { x: 2 }, { x: 1 }], idx);
        expect(idx).toEqual([0, 3]);
        idx = [];
        Utils.isUniqueArray(["a", "b", "b", "b"], idx);
        expect(idx).toEqual([1, 2]);
    });

    it("falls back to the original algorithm for values it cannot key", function () {
        var f = function () {};
        expect(Utils.isUniqueArray([f, function () {}, { a: 1 }])).toBe(true);
        expect(Utils.isUniqueArray([f, { a: 1 }, f])).toBe(false);
    });

    it("does not recurse forever on values that contain themselves (compiled schemas do)", function () {
        var a = { name: "a" }, b = { name: "b" }, idx = [], items;
        a.self = a;
        b.self = b;
        items = [a, b, a];
        expect(Utils.isUniqueArray(items, idx)).toBe(reference(items, []));
        expect(idx).toEqual([0, 2]);
        expect(Utils.isUniqueArray([a, b])).toBe(true);
    });

    it("handles very deeply nested items without a stack overflow, and still groups equal ones", function () {
        var deep = function (levels, leaf) {
            var v = { leaf: leaf }, i;
            for (i = 0; i < levels; i++) { v = { next: v }; }
            return v;
        };
        var idx = [];
        // 20000 levels: distinct items are told apart by their keys alone (areEqual, which is unchanged, would overflow on equal ones)
        expect(Utils.isUniqueArray([deep(20000, 1), deep(20000, 2)])).toBe(true);
        // 1000 levels: equal items are found and the same pair is reported
        expect(Utils.isUniqueArray([deep(1000, 1), deep(1000, 2), deep(1000, 1)], idx)).toBe(false);
        expect(idx).toEqual([0, 2]);
    });

    it("handles empty and one-item arrays", function () {
        expect(Utils.isUniqueArray([])).toBe(true);
        expect(Utils.isUniqueArray([{ a: 1 }])).toBe(true);
    });

    it("is no longer quadratic: 16000 distinct objects take well under a second (the original takes several seconds)", function () {
        var items = [], i, started, elapsed;
        for (i = 0; i < 16000; i++) { items.push({ id: i, tags: ["x", i % 7] }); }
        started = Date.now();
        expect(Utils.isUniqueArray(items)).toBe(true);
        elapsed = Date.now() - started;
        expect(elapsed).toBeLessThan(1000);
    });

    it("stays fast when maxItems is exceeded, which does not stop the uniqueItems check", function () {
        var validator = new ZSchema(), items = [], i, started, valid;
        for (i = 0; i < 12000; i++) { items.push({ id: i }); }
        started = Date.now();
        valid = validator.validate(items, { type: "array", maxItems: 10, uniqueItems: true });
        expect(valid).toBe(false);
        expect(Date.now() - started).toBeLessThan(1500);
    });

    it("still reports ARRAY_UNIQUE through the validator, with the indexes", function () {
        var validator = new ZSchema(), valid, errors;
        valid = validator.validate([{ a: 1 }, { a: 2 }, { a: 1 }], { type: "array", uniqueItems: true });
        errors = validator.getLastErrors();
        expect(valid).toBe(false);
        expect(errors.length).toBe(1);
        expect(errors[0].code).toBe("ARRAY_UNIQUE");
        expect(errors[0].params).toEqual([0, 2]);
        expect(validator.validate([{ a: 1 }, { a: 2 }, { a: 3 }], { type: "array", uniqueItems: true })).toBe(true);
    });
});
