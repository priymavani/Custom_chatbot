import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { connectToDatabase, disconnectFromDatabase } from "@/lib/mongodb";

let mongoServer = null;

export async function setupTestDatabase() {
  if (!mongoServer) {
    mongoServer = await MongoMemoryServer.create();
  }
  const uri = mongoServer.getUri();
  process.env.MONGODB_URI = uri;
  await connectToDatabase(uri);
  return uri;
}

export async function clearTestDatabase() {
  if (mongoose.connection.readyState !== 1) return;
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
}

export async function teardownTestDatabase() {
  await disconnectFromDatabase();
  if (mongoServer) {
    await mongoServer.stop();
    mongoServer = null;
  }
}
