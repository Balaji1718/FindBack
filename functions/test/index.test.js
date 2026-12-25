const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const sentMessages = [];
const mockTokens = {
  "owner-1": "token-owner-1",
  "claimant-1": "token-claimant-1",
};

const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === "firebase-admin") {
    return {
      initializeApp: () => {},
      firestore: () => ({
        collection: () => ({
          doc: (uid) => ({
            get: async () => ({
              data: () => ({fcmToken: mockTokens[uid]}),
            }),
          }),
        }),
      }),
      messaging: () => ({
        sendToDevice: async (token, payload) => {
          sentMessages.push({token, payload});
          return {successCount: 1};
        },
      }),
    };
  }
  if (request === "firebase-functions") {
    return {
      firestore: {
        document: () => ({
          onCreate: (handler) => handler,
          onUpdate: (handler) => handler,
        }),
      },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const fns = require("../index.js");
Module._load = originalLoad;

test("onClaimCreated notifies item owner via FCM", async () => {
  sentMessages.length = 0;
  await fns.onClaimCreated({data: () => ({ownerId: "owner-1"})}, {});
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].token, "token-owner-1");
  assert.equal(
      sentMessages[0].payload.notification.title,
      "New Claim Request",
  );
});

test("onClaimApproved notifies only on APPROVED transition", async () => {
  sentMessages.length = 0;
  await fns.onClaimApproved(
      {
        before: {data: () => ({status: "PENDING", claimantId: "claimant-1"})},
        after: {data: () => ({status: "APPROVED", claimantId: "claimant-1"})},
      },
      {},
  );
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].token, "token-claimant-1");
  assert.equal(sentMessages[0].payload.notification.title, "Claim Approved");

  sentMessages.length = 0;
  const noop = await fns.onClaimApproved(
      {
        before: {data: () => ({status: "APPROVED", claimantId: "claimant-1"})},
        after: {data: () => ({status: "APPROVED", claimantId: "claimant-1"})},
      },
      {},
  );
  assert.equal(noop, null);
  assert.equal(sentMessages.length, 0);
});

test("onItemReturned notifies on RETURNED transition", async () => {
  sentMessages.length = 0;
  await fns.onItemReturned(
      {
        before: {data: () => ({status: "APPROVED", claimantId: "claimant-1"})},
        after: {data: () => ({status: "RETURNED", claimantId: "claimant-1"})},
      },
      {},
  );
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].token, "token-claimant-1");
  assert.equal(sentMessages[0].payload.notification.title, "Item Returned");
});
