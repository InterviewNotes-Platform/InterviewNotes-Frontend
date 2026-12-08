import { describe, expect, it } from "vitest";
import { encodeMonoPcmWav, VoiceConversionError } from "./voiceWav";

function audio(channels: number[][], sampleRate = 16_000) {
   const rows = channels.map((row) => new Float32Array(row));
   return {
      numberOfChannels: rows.length,
      sampleRate,
      length: rows[0]?.length ?? 0,
      getChannelData: (channel: number) => rows[channel],
   };
}

describe("encodeMonoPcmWav", () => {
   it("writes a mono 16-bit PCM WAV header and mixes channels in memory", () => {
      const wav = encodeMonoPcmWav(audio([[1, -1], [0, 0.5]]));
      expect(wav.byteLength).toBe(48);
      expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
      expect(String.fromCharCode(...wav.slice(8, 12))).toBe("WAVE");
      const view = new DataView(wav.buffer);
      expect(view.getUint16(22, true)).toBe(1);
      expect(view.getUint16(34, true)).toBe(16);
      expect(view.getUint32(24, true)).toBe(16_000);
      expect(view.getInt16(44, true)).toBe(16384);
      expect(view.getInt16(46, true)).toBe(-8192);
   });

   it("refuses empty and over-duration audio", () => {
      expect(() => encodeMonoPcmWav(audio([[]]))).toThrow(VoiceConversionError);
      expect(() => encodeMonoPcmWav(audio([new Array(16_001 * 61).fill(0)]))).toThrow(/60 seconds/);
   });
});
