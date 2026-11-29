// GENERATED FROM schemas/classregister.schema.md — do not edit by hand.

import { createFormEngine } from '../../../kit/forms.js';
import { db } from './db.js';
import { schema } from './schema.js';

export const forms = createFormEngine(db);

export function formFor(entityName, options) {
  return forms.renderForm(schema, entityName, options);
}

export function listFor(entityName, options) {
  return forms.renderList(schema, entityName, options);
}
