import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import {
  failedSyncState,
  isPublicAddress,
  readLimitedBody,
  successfulSyncState,
  syncLeaseStaleBefore,
} from "./revenue-sync";

describe("financial sync connector safety", () => {
  it.each([
    "127.0.0.1",
    "10.10.0.1",
    "169.254.169.254",
    "192.168.1.2",
    "::1",
    "fc00::1",
    "fe80::1",
    "2001:db8::1",
    "::ffff:127.0.0.1",
  ])("rejects non-public address %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"])(
    "accepts public address %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  it("stops reading a chunked response as soon as the byte limit is exceeded", async () => {
    let emitted = 0;
    const stream = new Readable({
      read() {
        emitted += 1;
        this.push(Buffer.alloc(6));
        if (emitted === 3) this.push(null);
      },
    });
    await expect(readLimitedBody(stream, 10)).rejects.toThrow("Source response is too large");
    expect(stream.destroyed).toBe(true);
  });

  it("recovers only runs whose ten-minute lease has expired", () => {
    const now = new Date("2026-09-15T12:00:00Z");
    expect(syncLeaseStaleBefore(now).toISOString()).toBe("2026-09-15T11:50:00.000Z");
  });

  it("records success without retaining an old failure", () => {
    const now = new Date("2026-09-15T12:00:00Z");
    expect(successfulSyncState(60, 42, now)).toEqual({
      financialSyncStatus: "succeeded",
      financialSyncLastSuccessAt: now,
      financialSyncNextRunAt: new Date("2026-09-15T13:00:00Z"),
      financialSyncError: null,
      financialSyncLastRecordCount: 42,
    });
  });

  it("keeps the next scheduled attempt when a run fails", () => {
    const now = new Date("2026-09-15T12:00:00Z");
    expect(failedSyncState(15, "Source returned HTTP 503", now)).toEqual({
      financialSyncStatus: "failed",
      financialSyncNextRunAt: new Date("2026-09-15T12:15:00Z"),
      financialSyncError: "Source returned HTTP 503",
    });
  });
});