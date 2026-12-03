import mongodb, { type Db, type MongoClient } from "mongodb";
import logger from "../utils/logger.js";

let client: MongoClient | null = null;
let _db: Db | null = null;

/**
 * Kết nối MongoDB theo thứ tự ưu tiên biến môi trường:
 * MONGO_URI > SME_DB_URI > MOVIEREVIEWS_DB_URI (tương thích ngược).
 */
export async function connectDB(): Promise<{ client: MongoClient; db: Db }> {
  const uri =
    process.env.MONGO_URI || process.env.SME_DB_URI || process.env.MOVIEREVIEWS_DB_URI;
  const dbName =
    process.env.SME_DB_NAME || process.env.MOVIEREVIEWS_DB_NAME || process.env.DB_NAME;

  if (!uri) throw new Error("Missing env: MONGO_URI or SME_DB_URI");
  if (!dbName) throw new Error("Missing env: SME_DB_NAME");

  client = new mongodb.MongoClient(uri, {
    maxPoolSize: Number(process.env.DB_POOL_MAX) || 10,
    minPoolSize: Number(process.env.DB_POOL_MIN) || 2,
    maxIdleTimeMS: Number(process.env.DB_IDLE_MS) || 30_000,
    connectTimeoutMS: 10_000,
    serverSelectionTimeoutMS: 10_000,
  });
  await client.connect();
  await client.db(dbName).command({ ping: 1 });

  _db = client.db(dbName);
  logger.info(`MongoDB connected (db=${dbName})`);

  return { client, db: _db };
}

export function setDB(db: Db, cl: MongoClient | null = null): void {
  _db = db;
  if (cl) client = cl;
}

export function getDB(): Db {
  if (!_db) throw new Error("Database not connected. Call connectDB() first.");
  return _db;
}

export function getClient(): MongoClient {
  if (!client) throw new Error("Database not connected. Call connectDB() first.");
  return client;
}

export async function closeDB(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    _db = null;
    logger.info("MongoDB connection closed");
  }
}
