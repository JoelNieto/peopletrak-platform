import { Component, input } from '@angular/core';

/** Inline field error (server or client), linked with aria-describedby by id. */
@Component({
  selector: 'pt-field-error',
  host: { '[attr.id]': 'id()', class: 'pt-error', role: 'alert' },
  template: `{{ message() }}`,
})
export class FieldError {
  readonly id = input.required<string>();
  readonly message = input.required<string>();
}
