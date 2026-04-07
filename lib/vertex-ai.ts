import { GoogleGenAI } from "@google/genai";

let cachedClient: GoogleGenAI | null | undefined;
let cachedClientConfigKey: string | null | undefined;

export const VERTEX_MODEL = process.env.VERTEX_MODEL?.trim() || "gemini-3-flash-preview";
export const VERTEX_AI_CONFIG_ERROR =
  "Mangler AI-oppsett. For Vertex Express Mode: sett GOOGLE_API_KEY, GEMINI_API_KEY eller VERTEX_API_KEY. For vanlig Vertex AI: bruk GOOGLE_CLOUD_PROJECT og GOOGLE_CLOUD_LOCATION sammen med gyldige Google Cloud-credentials.";

export type ResolvedGoogleGenAiConfig = {
  authMode: "vertex_express" | "vertex_ai";
  clientOptions: ConstructorParameters<typeof GoogleGenAI>[0];
};

type EnvLike = Record<string, string | undefined>;

function readTrimmedEnvValue(env: EnvLike, ...keys: string[]): string {
  for (const key of keys) {
    const value = env[key]?.trim();
    if (value) {
      return value;
    }
  }

  return "";
}

export function resolveGoogleGenAiConfig(
  env: EnvLike = process.env,
): ResolvedGoogleGenAiConfig | null {
  const resolvedApiKey = readTrimmedEnvValue(env, "VERTEX_API_KEY", "GOOGLE_API_KEY", "GEMINI_API_KEY");
  const resolvedProject = readTrimmedEnvValue(env, "GOOGLE_CLOUD_PROJECT");
  const resolvedLocation = readTrimmedEnvValue(env, "GOOGLE_CLOUD_LOCATION", "VERTEX_AI_LOCATION") || "global";

  if (resolvedApiKey) {
    return {
      authMode: "vertex_express",
      clientOptions: {
        vertexai: true,
        apiKey: resolvedApiKey,
      },
    };
  }

  if (resolvedProject) {
    return {
      authMode: "vertex_ai",
      clientOptions: {
        vertexai: true,
        project: resolvedProject,
        location: resolvedLocation,
      },
    };
  }

  return null;
}

export function getVertexAiClient(): GoogleGenAI | null {
  const resolvedConfig = resolveGoogleGenAiConfig();
  if (!resolvedConfig) {
    cachedClient = null;
    cachedClientConfigKey = null;
    return cachedClient;
  }

  const configKey = JSON.stringify(resolvedConfig.clientOptions);
  if (cachedClient !== undefined && cachedClientConfigKey === configKey) {
    return cachedClient;
  }

  cachedClient = new GoogleGenAI(resolvedConfig.clientOptions);
  cachedClientConfigKey = configKey;

  return cachedClient;
}

export function cleanJsonResponseText(responseText: string): string {
  return responseText.replace(/```json/g, "").replace(/```/g, "").trim();
}
