export default function validateTestEnvironment() {
  const defaultBaseUrl = process.env.BASE_URL;
  if (!defaultBaseUrl || !process.env.API_BASE_URL) {
    throw new Error("Provide BASE_URL and API_BASE_URL for an isolated test installation.");
  }
  for (const value of [defaultBaseUrl, process.env.API_BASE_URL]) {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      throw new Error("Test endpoints must be HTTP(S) URLs without embedded credentials.");
    }
  }
}
