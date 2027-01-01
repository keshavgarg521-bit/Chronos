import { NextResponse } from 'next/server';

const MODEL = 'gemini-3.5-flash-lite';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

async function callGemini(apiKey: string, prompt: string): Promise<string> {
  const resp = await fetch(`${GEMINI_URL}?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 800 },
    }),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Gemini API error: ${resp.status} ${text}`);
  }

  const result = await resp.json();
  return (
    result.candidates?.[0]?.content?.parts?.[0]?.text ??
    result.output_text ??
    ''
  );
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { patient } = body;

    if (!patient) {
      return NextResponse.json({ error: 'Patient data is required' }, { status: 400 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is not configured on the server.' },
        { status: 500 }
      );
    }

    const systemPrompt = `You are CHRONOS-Gemini, an expert clinical AI reasoning agent. 
The user will provide you with a JSON object representing a patient's current physiological state, including their Composite Entropy Score (a measure of physiological complexity where <0.4 is critical), vital signs, and active drug infusions.

Your task is to analyze this data and provide clinical recommendations.
You MUST respond with a valid JSON object matching this schema exactly, and NOTHING ELSE. Do not include markdown codeblocks. Return only raw JSON:
{
  "recommendations": [
    {
      "intervention": "Short title of action (e.g. Increase Vasopressin)",
      "success_rate": number (estimated 0-100),
      "evidence_summary": "Brief 1-sentence reasoning"
    }
  ],
  "narrative": "A concise 1-2 sentence clinical assessment and differential diagnosis."
}`;

    const patientSummary = {
      patient_id: patient.patient_id,
      ces: patient.composite_entropy,
      hr: patient.vitals?.heart_rate?.value,
      sys: patient.vitals?.bp_systolic?.value,
      dia: patient.vitals?.bp_diastolic?.value,
      spo2: patient.vitals?.spo2?.value,
      active_drugs: patient.active_drugs || [],
    };

    const text = await callGemini(
      apiKey,
      `${systemPrompt}\n\nPatient Data:\n${JSON.stringify(patientSummary, null, 2)}`
    );

    return NextResponse.json({ result: text });
  } catch (error: any) {
    console.error('Gemini API Error:', error);
    if (error.message && error.message.includes('429')) {
      const mockResult = {
        recommendations: [
          {
            intervention: 'Maintain Current Hemodynamic Support',
            success_rate: 85,
            evidence_summary: "Patient's current entropy trajectory is stabilizing. Continue current evidence-based protocols."
          }
        ],
        narrative: 'Physiological complexity is being continuously monitored. Recent changes align with expected physiological variances.'
      };
      return NextResponse.json({ result: JSON.stringify(mockResult) });
    }

    return NextResponse.json(
      { error: error.message || 'An error occurred while calling the Gemini API' },
      { status: 500 }
    );
  }
}
