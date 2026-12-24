<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\Assistant\OrionAiAssistantService;
use App\Support\AiConfigHelper;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Symfony\Component\HttpFoundation\Response;

class AssistantController extends Controller
{
    public function status(): JsonResponse
    {
        $enabled = (bool) config('orion.assistant.enabled', false);
        $geminiKey = AiConfigHelper::normalizeSecret((string) config('orion.assistant.gemini.api_key', ''));
        $groqKey = AiConfigHelper::normalizeSecret((string) config('orion.assistant.groq.api_key', ''));

        $providerConfigured = $geminiKey !== ''
            ? 'gemini'
            : ($groqKey !== '' ? 'groq' : 'none');

        $fallbackProviderConfigured = ($geminiKey !== '' && $groqKey !== '') ? 'groq' : 'none';

        $geminiModel = AiConfigHelper::normalizeModel(
            (string) config('orion.assistant.gemini.model', AiConfigHelper::DEFAULT_GEMINI_MODEL),
            AiConfigHelper::DEFAULT_GEMINI_MODEL,
        );
        $groqModel = AiConfigHelper::normalizeModel(
            (string) config('orion.assistant.groq.model', AiConfigHelper::DEFAULT_GROQ_MODEL),
            AiConfigHelper::DEFAULT_GROQ_MODEL,
        );

        $model = $providerConfigured === 'gemini'
            ? $geminiModel
            : ($providerConfigured === 'groq' ? $groqModel : '');

        $fallbackModel = $fallbackProviderConfigured === 'groq' ? $groqModel : '';

        $configReason = null;
        if (! $enabled) {
            $configReason = 'Asisten AI belum diaktifkan pada server (ORION_AI_ENABLED=false).';
        } elseif ($providerConfigured === 'none') {
            $configReason = 'API key Gemini atau Groq belum dikonfigurasi pada server.';
        }

        return response()->json([
            'enabled' => $enabled && $providerConfigured !== 'none',
            'provider_configured' => $providerConfigured,
            'fallback_provider_configured' => $fallbackProviderConfigured,
            'model' => $model,
            'fallback_model' => $fallbackModel,
            'config_reason' => $configReason,
            'suggested_prompts' => [
                'Ringkas kondisi armada cabang saat ini',
                'Analisis DTC aktif dan data freeze-frame terbaru',
                'Prioritaskan unit dengan tegangan aki rendah',
            ],
        ]);
    }

    public function chat(Request $request, OrionAiAssistantService $assistant): JsonResponse
    {
        $maxChars = max(100, (int) config('orion.assistant.max_question_chars', 600));

        $validator = Validator::make($request->all(), [
            'message' => ['required', 'string', 'min:2', "max:{$maxChars}"],
            'history' => ['nullable', 'array', 'max:6'],
            'history.*.role' => ['required_with:history', 'string', 'in:user,assistant'],
            'history.*.text' => ['required_with:history', 'string', 'max:600'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'message' => 'Pertanyaan atau riwayat percakapan tidak valid.',
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $data = $validator->validated();
        $history = is_array($data['history'] ?? null) ? $data['history'] : [];

        return response()->json(
            $assistant->ask((string) $data['message'], $history)
        );
    }
}
