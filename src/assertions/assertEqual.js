export function assertEqual(name, expected, actual) {
  return {
    name,
    expected,
    actual,
    passed: expected === actual,
  };
}