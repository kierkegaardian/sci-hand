import { registerHooks } from 'node:module';

// The OAuth library imports a base class that only exists inside the Cloudflare runtime.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') return { url: 'data:text/javascript,export class WorkerEntrypoint {}', shortCircuit: true };
    return next(specifier, context);
  },
});
