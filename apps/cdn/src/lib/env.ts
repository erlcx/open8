import { internalSecret, serviceUrl, siteOrigins } from "@open8/service-config";

export const env = {
  port: Number(process.env.PORT ?? 4002),
  /** Auth service used to validate the uploader's session. */
  authServiceUrl: serviceUrl("AUTH_SERVICE_URL"),
  /** Platform API, which knows who may upload. */
  apiServiceUrl: serviceUrl("API_SERVICE_URL"),
  corsOrigins: siteOrigins,
  /** Required on the server-to-server internal routes (e.g. caching a Roblox avatar). */
  internalSecret,
  /** Max accepted upload size in bytes (default 8 MB). */
  maxUploadBytes: Number(process.env.CDN_MAX_UPLOAD_BYTES ?? 8 * 1024 * 1024),
  /** S3-compatible object storage. Defaults target the one in docker-compose.yml. */
  s3: {
    endpoint: (process.env.S3_ENDPOINT ?? "http://localhost:9000").replace(/\/$/, ""),
    region: process.env.S3_REGION ?? "us-east-1",
    accessKeyId: process.env.S3_ACCESS_KEY ?? "open8",
    secretAccessKey: process.env.S3_SECRET_KEY ?? "open8secret",
    bucket: process.env.S3_BUCKET ?? "open8-cdn",
    /** Puts the bucket in the path, not the domain. Self-hosted S3 needs it. */
    forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? "true") === "true"
  }
};
