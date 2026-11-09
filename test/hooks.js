export async function resolve(specifier, context, nextResolve) {
  const queryIndex = specifier.indexOf("?");
  if (queryIndex !== -1) {
    specifier = specifier.slice(0, queryIndex);
  }
  return nextResolve(specifier, context);
}
