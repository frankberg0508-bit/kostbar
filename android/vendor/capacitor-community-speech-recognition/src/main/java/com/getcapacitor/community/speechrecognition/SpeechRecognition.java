package com.getcapacitor.community.speechrecognition;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;

@CapacitorPlugin(
    permissions = { @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = SpeechRecognition.SPEECH_RECOGNITION) }
)
public class SpeechRecognition extends Plugin implements Constants {

    public static final String TAG = "SpeechRecognition";
    private static final String LISTENING_EVENT = "listeningState";
    static final String SPEECH_RECOGNITION = "speechRecognition";

    private Receiver languageReceiver;
    private SpeechRecognizer speechRecognizer;

    // Erkenner und Listener leben auf dem Main Thread. isListening liest nur den Status.
    private volatile boolean listening = false;
    private SpeechRecognitionListener activeListener;

    @Override
    protected void handleOnDestroy() {
        activeListener = null;
        listening = false;
        destroyRecognizer();
        super.handleOnDestroy();
    }

    private void destroyRecognizer() {
        if (speechRecognizer != null) {
            speechRecognizer.destroy();
            speechRecognizer = null;
        }
    }

    @PluginMethod
    public void available(PluginCall call) {
        Logger.info(getLogTag(), "Called for available(): " + isSpeechRecognitionAvailable());
        boolean val = isSpeechRecognitionAvailable();
        JSObject result = new JSObject();
        result.put("available", val);
        call.resolve(result);
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (!isSpeechRecognitionAvailable()) {
            call.unavailable(NOT_AVAILABLE);
            return;
        }

        if (getPermissionState(SPEECH_RECOGNITION) != PermissionState.GRANTED) {
            call.reject(MISSING_PERMISSION);
            return;
        }

        String language = call.getString("language", Locale.getDefault().toString());
        int maxResults = call.getInt("maxResults", MAX_RESULTS);
        String prompt = call.getString("prompt", null);
        boolean partialResults = call.getBoolean("partialResults", false);
        boolean popup = call.getBoolean("popup", false);
        int allowForSilence = call.getInt("allowForSilence", 0);
        Integer recognitionId = call.getInt("recognitionId");
        beginListening(language, maxResults, prompt, partialResults, popup, call, allowForSilence, recognitionId);
    }

    @PluginMethod
    public void stop(final PluginCall call) {
        Integer recognitionId = call.getInt("recognitionId");
        bridge.getWebView().post(() -> {
            try {
                SpeechRecognitionListener listener = activeListener;
                if (listener != null && !listener.stopping
                    && (recognitionId == null || recognitionId.equals(listener.recognitionId))) {
                    listener.stopping = true;
                    speechRecognizer.stopListening();
                }
                call.resolve(new JSObject().put("status", "stopped"));
            } catch (Exception ex) {
                call.reject(ex.getLocalizedMessage());
            }
        });
    }

    @PluginMethod
    public void getSupportedLanguages(PluginCall call) {
        if (languageReceiver == null) {
            languageReceiver = new Receiver(call);
        }

        List<String> supportedLanguages = languageReceiver.getSupportedLanguages();
        if (supportedLanguages != null) {
            JSONArray languages = new JSONArray(supportedLanguages);
            call.resolve(new JSObject().put("languages", languages));
            return;
        }

        Intent detailsIntent = new Intent(RecognizerIntent.ACTION_GET_LANGUAGE_DETAILS);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            detailsIntent.setPackage("com.google.android.googlequicksearchbox");
        }
        bridge.getActivity().sendOrderedBroadcast(detailsIntent, null, languageReceiver, null, Activity.RESULT_OK, null, null);
    }

    @PluginMethod
    public void isListening(PluginCall call) {
        call.resolve(new JSObject().put("listening", SpeechRecognition.this.listening));
    }

    @ActivityCallback
    private void listeningResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }

        int resultCode = result.getResultCode();
        if (resultCode == Activity.RESULT_OK) {
            try {
                ArrayList<String> matchesList = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                JSObject resultObj = new JSObject();
                resultObj.put("matches", new JSArray(matchesList));
                call.resolve(resultObj);
            } catch (Exception ex) {
                call.reject(ex.getMessage());
            }
        } else {
            call.reject(Integer.toString(resultCode));
        }

        listening = false;
    }

    private boolean isSpeechRecognitionAvailable() {
        return SpeechRecognizer.isRecognitionAvailable(bridge.getContext());
    }

    private void beginListening(
        String language,
        int maxResults,
        String prompt,
        final boolean partialResults,
        boolean showPopup,
        PluginCall call,
        int allowForSilence,
        Integer recognitionId
    ) {
        Logger.info(getLogTag(), "Beginning to listen for audible speech");

        final Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, maxResults);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, bridge.getActivity().getPackageName());
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, partialResults);
        intent.putExtra("android.speech.extra.DICTATION_MODE", partialResults);

        if (allowForSilence > 0 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // Der Google-Erkenner liest diese Extras mit getIntExtra. Bei Long
            // sieht er 0 und fällt auf die Erkennung eines einzelnen Satzes zurück.
            intent.putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION,
                RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS);
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, allowForSilence);
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, allowForSilence);
        }

        if (prompt != null) {
            intent.putExtra(RecognizerIntent.EXTRA_PROMPT, prompt);
        }

        if (showPopup) {
            startActivityForResult(call, intent, "listeningResult");
        } else {
            bridge.getWebView().post(() -> {
                try {
                    // Nach einem Terminal-Callback kann dieselbe Instanz erneut starten.
                    // Nur eine hängende Vorgängerrunde muss vorab abgebrochen werden.
                    if (activeListener != null) {
                        activeListener = null;
                        speechRecognizer.cancel();
                    }
                    if (speechRecognizer == null) {
                        speechRecognizer = SpeechRecognizer.createSpeechRecognizer(bridge.getActivity());
                    }
                    activeListener = new SpeechRecognitionListener(call, partialResults, recognitionId);
                    speechRecognizer.setRecognitionListener(activeListener);
                    speechRecognizer.startListening(intent);
                    listening = true;
                    if (partialResults) call.resolve();
                } catch (Exception ex) {
                    activeListener = null;
                    listening = false;
                    call.reject(ex.getMessage());
                }
            });
        }
    }

    private class SpeechRecognitionListener implements RecognitionListener {

        private final PluginCall call;
        private final boolean partialResults;
        private final Integer recognitionId;
        private JSONArray previousPartialResults = new JSONArray();
        private boolean stopping;

        SpeechRecognitionListener(PluginCall call, boolean partialResults, Integer recognitionId) {
            this.call = call;
            this.partialResults = partialResults;
            this.recognitionId = recognitionId;
        }

        private JSObject eventData() {
            JSObject data = new JSObject();
            if (recognitionId != null) data.put("recognitionId", recognitionId);
            return data;
        }

        private boolean finish() {
            if (activeListener != this) return false;
            activeListener = null;
            listening = false;
            return true;
        }

        @Override
        public void onReadyForSpeech(Bundle params) {}

        @Override
        public void onBeginningOfSpeech() {
            if (activeListener == this) notifyListeners(LISTENING_EVENT, eventData().put("status", "started"));
        }

        @Override
        public void onRmsChanged(float rmsdB) {}

        @Override
        public void onBufferReceived(byte[] buffer) {}

        @Override
        public void onEndOfSpeech() {
            // Das Ende eines Sprechabschnitts ist kein Terminal-Callback.
            // stop() muss den Erkenner weiterhin erreichen können.
            if (activeListener == this) notifyListeners(LISTENING_EVENT, eventData().put("status", "stopped"));
        }

        @Override
        public void onError(int error) {
            Logger.info(getLogTag(), "onError: code=" + error + ", recognitionId=" + recognitionId
                + ", active=" + (activeListener == this));
            if (!finish()) return;
            if (error == SpeechRecognizer.ERROR_SERVER_DISCONNECTED) destroyRecognizer();
            String message = getErrorText(error);
            if (recognitionId != null && partialResults) {
                // start() hat bei Teilresultaten bereits aufgelöst.
                notifyListeners("recognitionEnd", eventData().put("code", error).put("message", message));
            } else {
                call.reject(message, Integer.toString(error));
            }
        }

        @Override
        public void onResults(Bundle results) {
            if (!finish()) return;
            ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            JSArray data = matches == null ? new JSArray() : new JSArray(matches);
            if (!partialResults) {
                call.resolve(eventData().put("status", "success").put("matches", data));
            } else {
                String event = recognitionId == null ? "partialResults" : "recognitionEnd";
                notifyListeners(event, eventData().put("matches", data));
            }
        }

        @Override
        public void onPartialResults(Bundle partial) {
            if (activeListener != this) return;
            ArrayList<String> matches = partial.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (matches == null || matches.isEmpty()) return;
            JSArray data = new JSArray(matches);
            if (!previousPartialResults.toString().equals(data.toString())) {
                previousPartialResults = data;
                notifyListeners("partialResults", eventData().put("matches", data));
            }
        }

        @Override
        public void onSegmentResults(Bundle results) {
            if (activeListener != this) return;
            ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (matches != null && !matches.isEmpty()) {
                notifyListeners("segmentResults", eventData().put("matches", new JSArray(matches)));
            }
        }

        @Override
        public void onEndOfSegmentedSession() {
            if (!finish()) return;
            notifyListeners("endOfSegmentedSession", eventData());
            if (recognitionId != null && partialResults) notifyListeners("recognitionEnd", eventData());
        }

        @Override
        public void onEvent(int eventType, Bundle params) {}
    }

    private String getErrorText(int errorCode) {
        String message;
        switch (errorCode) {
            case SpeechRecognizer.ERROR_AUDIO:
                message = "Audio recording error";
                break;
            case SpeechRecognizer.ERROR_CLIENT:
                message = "Client side error";
                break;
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                message = "Insufficient permissions";
                break;
            case SpeechRecognizer.ERROR_NETWORK:
                message = "Network error";
                break;
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                message = "Network timeout";
                break;
            case SpeechRecognizer.ERROR_NO_MATCH:
                message = "No match";
                break;
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                message = "RecognitionService busy";
                break;
            case SpeechRecognizer.ERROR_SERVER_DISCONNECTED:
                message = "Speech recognition service disconnected";
                break;
            case SpeechRecognizer.ERROR_SERVER:
                message = "error from server";
                break;
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                message = "No speech input";
                break;
            default:
                message = "Didn't understand, please try again.";
                break;
        }
        return message;
    }
}
