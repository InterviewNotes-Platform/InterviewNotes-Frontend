/** Browser-memory conversion of a recorded clip to mono 16-bit PCM WAV. Nothing is written to storage. */

export const VOICE_MAX_SECONDS = 60;

export class VoiceConversionError extends Error {}

export type AudioBufferLike = {
   numberOfChannels: number;
   sampleRate: number;
   length: number;
   getChannelData: (channel: number) => Float32Array;
};

const writeAscii = (view: DataView, offset: number, text: string) => {
   for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
};

/** Encode one mono 16-bit PCM WAV. The input is mixed down by averaging channels; no prosody or speech analysis occurs. */
export function encodeMonoPcmWav(audio: AudioBufferLike): Uint8Array {
   if (audio.numberOfChannels < 1 || audio.numberOfChannels > 8) throw new VoiceConversionError("The recording has no usable audio channel.");
   if (audio.sampleRate < 8_000 || audio.sampleRate > 48_000) throw new VoiceConversionError("The recording sample rate is outside the accepted range.");
   if (audio.length <= 0) throw new VoiceConversionError("The recording is empty.");
   if (audio.length / audio.sampleRate > VOICE_MAX_SECONDS) throw new VoiceConversionError("The recording is longer than 60 seconds.");

   const frames = Math.min(audio.length, Math.floor(audio.sampleRate * VOICE_MAX_SECONDS));
   const bytes = new ArrayBuffer(44 + frames * 2);
   const view = new DataView(bytes);
   writeAscii(view, 0, "RIFF");
   view.setUint32(4, 36 + frames * 2, true);
   writeAscii(view, 8, "WAVE");
   writeAscii(view, 12, "fmt ");
   view.setUint32(16, 16, true);
   view.setUint16(20, 1, true); // PCM
   view.setUint16(22, 1, true); // mono
   view.setUint32(24, audio.sampleRate, true);
   view.setUint32(28, audio.sampleRate * 2, true);
   view.setUint16(32, 2, true);
   view.setUint16(34, 16, true);
   writeAscii(view, 36, "data");
   view.setUint32(40, frames * 2, true);

   const channels = Array.from({ length: audio.numberOfChannels }, (_, channel) => audio.getChannelData(channel));
   for (let frame = 0; frame < frames; frame += 1) {
      let mixed = 0;
      for (const data of channels) mixed += data[frame] ?? 0;
      mixed /= channels.length;
      const clamped = Math.max(-1, Math.min(1, mixed));
      view.setInt16(44 + frame * 2, Math.round(clamped * 32767), true);
   }
   return new Uint8Array(bytes);
}

/** Decode a MediaRecorder clip and return a bounded mono PCM WAV, all in browser memory. */
export async function blobToMonoPcmWav(blob: Blob): Promise<Uint8Array> {
   if (typeof AudioContext === "undefined") throw new VoiceConversionError("This browser cannot convert recorded audio.");
   const context = new AudioContext({ sampleRate: 16_000 });
   try {
      const bytes = await blob.arrayBuffer();
      const decoded = await context.decodeAudioData(bytes);
      return encodeMonoPcmWav(decoded);
   } catch (error) {
      if (error instanceof VoiceConversionError) throw error;
      throw new VoiceConversionError("The recording could not be converted to WAV.");
   } finally {
      await context.close().catch(() => undefined);
   }
}
