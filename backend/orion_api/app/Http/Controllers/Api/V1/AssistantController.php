<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\Assistant\OrionAiAssistantService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Symfony\Component\HttpFoundation\Response;

class AssistantController extends Controller
{
    public function status(): JsonResponse
    {
        $enabled = (bool) config('orion.assistant.enabled', false);
        $geminiKey = (string) config('orion.assistant.gemini.api_key', '');
        $groqKey = (string) config('orion.assistant.groq.api_key', '');

        $providerConfigured = $geminiKey !== ''
            ? 'gemini'
            : ($groqKey !== '' ? 'groq' : 'none');

        $model = $providerConfigured === 'gemini'
            ? (string) config('orion.assistant.gemini.model', 'gemini-2.5-flash-lite')
            : ($providerConfigured === 'groq'
                ? (string) config('orion.assistant.groq.model', 'llama-3.3-70b-versatile')
                : '');

        return response()->json([
            'enabled' => $enabled && $providerConfigured !== 'none',
            'provider_configured' => $providerConfigured,
            'model' => $model,
            'suggested_prompts' => [
                'Mobil mana saja yang sedang di luar yard?',
                'Urutkan aki terendah saat ini',
                'Bagaimana hasil uji OBD-II Mitsubishi Xpander?',
                'Apa aturan keselamatan H8 saat pasang ORION?',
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
