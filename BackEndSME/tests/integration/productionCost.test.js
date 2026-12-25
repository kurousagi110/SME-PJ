import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { MongoClient, ObjectId } from "mongodb";

const uri = process.env.MONGO_TEST_URI;
const dbName = `sme_test_production_${process.pid}`;
const { state } = await import("../../src/models/donHangState.ts");
const { applyInventoryOnCompleted } = await import("../../src/models/donHangInventory.ts");

describe("Giá trị nguyên liệu của phiếu nhập thành phẩm", { skip: uri ? false : "Chưa đặt MONGO_TEST_URI" }, () => {
  let client;
  let db;
  before(async () => {
    client = await new MongoClient(uri).connect();
    db = client.db(dbName);
    Object.assign(state, {
      client, don_hang: db.collection("don_hang"), san_pham_col: db.collection("san_pham"), nguyen_lieu_col: db.collection("nguyen_lieu"),
    });
  });
  after(async () => { await db.dropDatabase(); await client.close(); });

  it("chốt theo giá vốn lúc xuất kho", async () => {
    const spId = new ObjectId();
    await db.collection("san_pham").insertOne({ _id: spId, ma_sp: "TP", so_luong: 0, nguyen_lieu: [{ ma_nl: "NL", so_luong: 2 }] });
    await db.collection("nguyen_lieu").insertOne({ ma_nl: "NL", so_luong: 100, gia_von: 10_000, gia_nhap: 9_000 });
    const doc = { _id: new ObjectId(), ma_dh: "SX", loai_don: "prod_receipt", trang_thai: "completed",
      san_pham: [{ loai_hang: "san_pham", san_pham_id: spId, ma_sp: "TP", so_luong: 3 }] };
    await db.collection("don_hang").insertOne(doc);
    await client.withSession((session) => session.withTransaction(() => applyInventoryOnCompleted(doc, { session })));
    assert.equal((await db.collection("don_hang").findOne({ _id: doc._id })).gia_tri_nguyen_lieu, 60_000);
    assert.equal((await db.collection("nguyen_lieu").findOne({ ma_nl: "NL" })).so_luong, 94);
  });
});
