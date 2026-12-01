/* eslint-disable fiori-custom/sap-no-navigator -- getUserMedia e MediaRecorder não existem no sap.ui.Device (mesmo motivo do push.ts) */
export interface AudioRecording {
    blob: Blob;
    mimeType: string;
    fileName: string;
    durationSeconds: number;
}

export type MicrophoneFailure = "denied" | "unavailable";

export class MicrophoneError extends Error {

    public constructor(public readonly reason: MicrophoneFailure) {
        super(reason);
        this.name = "MicrophoneError";
    }

}

export const MAX_RECORDING_SECONDS = 300;

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"];
const EXTENSIONS: Record<string, string | undefined> = { "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a" };
const BITS_PER_SECOND = 64_000;
const DENIED_ERRORS = ["NotAllowedError", "SecurityError"];
const MS_PER_SECOND = 1000;

function pickMimeType(): string {
    const mimeType = typeof MediaRecorder === "undefined" ? undefined : MIME_CANDIDATES.find((candidate) => MediaRecorder.isTypeSupported(candidate));

    if (!mimeType) {
        throw new MicrophoneError("unavailable");
    }

    return mimeType;
}

/** O tipo do Blob e do upload vai sem os codecs ("audio/webm;codecs=opus" -> "audio/webm"). */
function baseMimeType(mimeType: string): string {
    return mimeType.split(";")[0];
}

async function openMicrophone(): Promise<MediaStream> {
    if (!navigator.mediaDevices) {
        throw new MicrophoneError("unavailable");
    }

    try {
        return await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
        const name = (error as Partial<Error> | null)?.name ?? "";

        throw new MicrophoneError(DENIED_ERRORS.includes(name) ? "denied" : "unavailable");
    }
}

/** Entre 1 s e o limite: a duração é o cronômetro, sem decodificar o áudio. */
function clampSeconds(elapsedMs: number): number {
    return Math.min(MAX_RECORDING_SECONDS, Math.max(1, Math.round(elapsedMs / MS_PER_SECOND)));
}

function recordingFileName(mimeType: string): string {
    return `audio-${Date.now()}.${EXTENSIONS[mimeType] ?? "webm"}`;
}

/** Gravação com MediaRecorder e o stream do microfone. Não sabe de tela: quem mostra o cronômetro é a seção. */
export default class AudioRecorder {

    private recorder?: MediaRecorder;

    private stream?: MediaStream;

    private chunks: Blob[] = [];

    private mimeType = "";

    private startedAt = 0;

    /** Pede o microfone e começa a gravar. Lança MicrophoneError se não houver permissão, dispositivo ou suporte. */
    public async start(): Promise<void> {
        const mimeType = pickMimeType();
        const stream = await openMicrophone();

        this.release();
        this.chunks = [];
        this.mimeType = mimeType;

        try {
            this.recorder = this.createRecorder(stream, mimeType);
        } catch {
            stream.getTracks().forEach((track) => track.stop());
            throw new MicrophoneError("unavailable");
        }

        this.stream = stream;
        this.startedAt = Date.now();
    }

    public isRecording(): boolean {
        return this.recorder?.state === "recording";
    }

    public elapsedSeconds(): number {
        return this.isRecording() ? Math.floor((Date.now() - this.startedAt) / MS_PER_SECOND) : 0;
    }

    /** Para e devolve o áudio pronto para upload; libera o microfone. */
    public stop(): Promise<AudioRecording> {
        const recorder = this.recorder;

        if (!recorder || recorder.state !== "recording") {
            return Promise.reject(new Error("recording not started"));
        }

        const durationSeconds = clampSeconds(Date.now() - this.startedAt);

        return new Promise((resolve) => {
            recorder.addEventListener("stop", () => resolve(this.finish(durationSeconds)), { once: true });
            recorder.stop();
        });
    }

    /** Descarta a gravação em andamento (ou nada) e libera o microfone. */
    public discard(): void {
        if (this.isRecording()) {
            this.recorder?.stop();
        }

        this.release();
    }

    private createRecorder(stream: MediaStream, mimeType: string): MediaRecorder {
        const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: BITS_PER_SECOND });

        recorder.addEventListener("dataavailable", (event: BlobEvent) => {
            if (event.data.size > 0) {
                this.chunks.push(event.data);
            }
        });
        recorder.start();

        return recorder;
    }

    private finish(durationSeconds: number): AudioRecording {
        const mimeType = baseMimeType(this.mimeType);
        const blob = new Blob(this.chunks, { type: mimeType });

        this.release();

        return { blob, mimeType, fileName: recordingFileName(mimeType), durationSeconds };
    }

    private release(): void {
        this.stream?.getTracks().forEach((track) => track.stop());
        this.stream = undefined;
        this.recorder = undefined;
        this.chunks = [];
    }

}
