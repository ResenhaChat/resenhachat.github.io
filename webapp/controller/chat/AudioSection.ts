import type TextArea from "sap/m/TextArea";
import type Chat from "../Chat.controller";
import type { UiState } from "../../Component";
import AudioRecorder, { MAX_RECORDING_SECONDS, MicrophoneError } from "../../util/audioRecorder";
import type { AudioRecording } from "../../util/audioRecorder";
import { isAbortError } from "../../util/errors";
import type { ChatActivity } from "../../service/RealtimeEvents";

type RecorderState = UiState["recorder"];

const TICK_MS = 1000;
const IDLE: RecorderState = { active: false, starting: false, live: false, uploading: false, progress: 0, seconds: 0, viewOnce: false };

function micErrorKey(error: unknown): string {
    return error instanceof MicrophoneError && error.reason === "denied" ? "micDenied" : "micUnavailable";
}

/**
 * Gravação de áudio do composer: o microfone vira o botão quando o campo está vazio, a barra mostra o cronômetro,
 * a lixeira descarta (ou cancela o envio) e o botão enviar para a gravação e envia. No limite de 5 min a gravação
 * para e fica pronta para enviar. O estado da barra é ui>/recorder (JSONModel "ui", só UI).
 */
export default class AudioSection {

    private readonly recorder = new AudioRecorder();

    private pending: AudioRecording | null = null;

    private uploadAbort?: AbortController;

    private ticker?: number;

    /** Conversa em que a gravação começou: o envio vai para ela, mesmo que a tela já tenha mudado. */
    private recordingConversationId = "";

    /** Geração da barra: fechar (ou descartar) invalida o que ainda estiver em voo. */
    private session = 0;

    public constructor(private readonly controller: Chat) { }

    public destroy(): void {
        this.onDiscard();
    }

    /** Toque no microfone: a barra abre em "aguardando" e só vira "gravando" depois da permissão. */
    public onStart = async (): Promise<void> => {
        if (this.isActive()) {
            return;
        }

        const session = this.session;

        this.recordingConversationId = this.controller.getOpenConversationId();
        this.setRecorder({ ...IDLE, active: true, starting: true });

        try {
            await this.recorder.start();
        } catch (error) {
            if (session === this.session) {
                this.close();
                this.controller.showToast(micErrorKey(error));
            }

            return;
        }

        if (session !== this.session) {
            this.recorder.discard();
            return;
        }

        this.setRecorder({ starting: false, live: true });
        this.announce("recording");
        this.stopTicker();
        this.ticker = window.setInterval(this.tick, TICK_MS);
    };

    /** Enviar com a barra: para a gravação (se estiver rodando) e envia; com upload em curso, não faz nada. */
    public onSend = async (): Promise<void> => {
        if (this.isUploading()) {
            return;
        }

        const session = this.session;
        const recording = await this.collect();

        if (!recording || session !== this.session) {
            return;
        }

        const abort = new AbortController();
        const replyToId = this.controller.messageActions.getReplyId();

        this.uploadAbort = abort;
        this.setRecorder({ live: false, uploading: true, progress: 0 });
        this.announce("uploading");

        try {
            await this.upload(recording, replyToId, abort.signal);
            this.close();
            this.controller.messageActions.forgetSentReply(replyToId);
            this.controller.messages.refreshMessages();
            this.controller.conversations.refresh();
        } catch (error) {
            if (!isAbortError(error)) {
                this.setRecorder({ uploading: false });
                await this.controller.handleError(error, "mediaSendError");
            }
        } finally {
            if (this.uploadAbort === abort) {
                this.uploadAbort = undefined;
            }
        }
    };

    /** Lixeira: descarta a gravação ou cancela o envio em andamento; o microfone é liberado sempre. */
    public onDiscard = (): void => {
        this.uploadAbort?.abort();
        this.uploadAbort = undefined;
        this.recorder.discard();
        this.stopTicker();
        this.close();
    };

    private readonly tick = (): void => {
        const seconds = this.recorder.elapsedSeconds();

        this.setRecorder({ seconds });
        this.announce("recording");

        if (seconds >= MAX_RECORDING_SECONDS) {
            this.controller.showToast("audioTooLong");
            void this.collect();
        }
    };

    /** Para a gravação em andamento e guarda o resultado; sem gravação ativa devolve o que já está pronto (ou null). */
    private async collect(): Promise<AudioRecording | null> {
        if (this.recorder.isRecording()) {
            const session = this.session;

            this.stopTicker();

            const recording = await this.recorder.stop();

            if (session !== this.session) {
                return null;
            }

            this.pending = recording;
            this.setRecorder({ live: false, seconds: recording.durationSeconds });
        }

        return this.pending;
    }

    /** Upload Kind Audio com a duração medida; a conversa é a de início da gravação. */
    private async upload(recording: AudioRecording, replyToId: string | undefined, signal: AbortSignal): Promise<void> {
        const conversationId = this.recordingConversationId;
        const media = this.controller.getAppComponent().getMediaService();
        const viewOnce = this.controller.getUiModel().getProperty("/recorder/viewOnce") === true;
        const uploadId = await media.upload(recording.blob, {
            conversationId,
            kind: "Audio",
            fileName: recording.fileName,
            mimeType: recording.mimeType,
            size: recording.blob.size,
            durationSeconds: recording.durationSeconds
        }, (fraction) => this.reportUploadProgress(fraction), signal);

        await media.sendUploaded(conversationId, uploadId, { caption: "", viewOnce, replyToId }, signal);
    }

    private close(): void {
        this.session += 1;
        this.pending = null;
        this.setRecorder({ ...IDLE });
        (this.controller.byId("composerInput") as TextArea | undefined)?.focus();
    }

    /** Avisa a conversa da gravação; o throttle do RealtimeService limita a frequência. */
    private announce(activity: ChatActivity): void {
        this.controller.getRealtime().sendActivity(this.recordingConversationId, activity);
    }

    private reportUploadProgress(fraction: number): void {
        this.setRecorder({ progress: Math.round(fraction * 100) });
        this.announce("uploading");
    }

    private stopTicker(): void {
        window.clearInterval(this.ticker);
        this.ticker = undefined;
    }

    private isActive(): boolean {
        return this.controller.getUiModel().getProperty("/recorder/active") === true;
    }

    private isUploading(): boolean {
        return this.controller.getUiModel().getProperty("/recorder/uploading") === true;
    }

    private setRecorder(patch: Partial<RecorderState>): void {
        const ui = this.controller.getUiModel();

        Object.entries(patch).forEach(([key, value]) => ui.setProperty(`/recorder/${key}`, value));
    }

}
