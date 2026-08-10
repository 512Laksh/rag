/**
 * Express middleware factory for Zod request body validation.
 *
 * Usage:
 *   router.post('/endpoint', validateRequest(myZodSchema), handler);
 *
 * On validation failure, responds with 400 and structured error details.
 */
export function validateRequest(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);

    if (!result.success) {
      const error = new Error('Validation failed');
      error.statusCode = 400;
      error.details = result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }));

      // Attach formatted message
      const fields = error.details.map((d) => `${d.field}: ${d.message}`).join('; ');
      error.message = `Validation failed: ${fields}`;

      return next(error);
    }

    // Attach validated data to request
    req.validatedBody = result.data;
    next();
  };
}
