// Self-check for first-name guessing. Run: npm test
import assert from "node:assert/strict";
import { firstName } from "../src/lib/name.ts";

assert.equal(firstName("Buenaventorada E. Cenabre"), "Buenaventorada");
assert.equal(firstName("Maria Luisa E. Cenabre"), "Maria Luisa");
assert.equal(firstName("Maria Luisa Santos"), "Maria");
assert.equal(firstName("Sulpicio Cenabre"), "Sulpicio");
assert.equal(firstName("Cenabre, Maria Luisa E."), "Maria Luisa");
assert.equal(firstName("Sulpicio Cenabre Jr."), "Sulpicio");
assert.equal(firstName("  "), "");
console.log("names: ok");
