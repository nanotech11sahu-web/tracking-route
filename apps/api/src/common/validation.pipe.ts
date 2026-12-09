import { ValidationError, ValidationPipe } from '@nestjs/common';
import type { FieldError } from '@fieldtrack/shared';
import { AppError } from './errors';

function flatten(errors: ValidationError[], prefix = ''): FieldError[] {
  const out: FieldError[] = [];
  for (const e of errors) {
    const field = prefix ? `${prefix}.${e.property}` : e.property;
    for (const [code, message] of Object.entries(e.constraints ?? {})) {
      out.push({ field, code: code === 'whitelistValidation' ? 'unknown_field' : code, message });
    }
    if (e.children?.length) out.push(...flatten(e.children, field));
  }
  return out;
}

export const globalValidationPipe = () =>
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    stopAtFirstError: false,
    exceptionFactory: (errors) => {
      const details = flatten(errors);
      return new AppError('VALIDATION_FAILED', details.map((d) => `${d.field}: ${d.message}`).join('; ') || 'Invalid input', 400, details);
    },
  });
