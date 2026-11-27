import assert from "node:assert/strict";
import test from "node:test";
import { validateCompleted, validateTitle } from "../src/validate.js";

test("rejects a missing or blank title", () => {
  assert.equal(validateTitle(undefined), "Title is required.");
  assert.equal(validateTitle(42), "Title is required.");
  assert.equal(validateTitle(""), "Title is required.");
  assert.equal(validateTitle("   "), "Title is required.");
});

test("accepts a title within the length limit", () => {
  assert.equal(validateTitle("Ship the API"), null);
  assert.equal(validateTitle(` ${"a".repeat(200)} `), null);
});

test("rejects a title longer than 200 characters", () => {
  const error = validateTitle("a".repeat(201));
  assert.match(error, /200 characters or fewer/);
});

test("accepts only boolean completed values", () => {
  assert.equal(validateCompleted(true), null);
  assert.equal(validateCompleted(false), null);
  assert.equal(validateCompleted("true"), "Completed must be true or false.");
  assert.equal(validateCompleted(1), "Completed must be true or false.");
  assert.equal(validateCompleted(undefined), "Completed must be true or false.");
});
