/**
 * Multi-provider LLM client supporting Gemini, OpenAI, and Anthropic via built-in fetch.
 */

export function extractJson(rawText) {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate);
}

export class LlmClient {
  constructor({ provider, model, apiKey, fetchImpl = fetch }) {
    this.provider = provider;
    this.model = model;
    this.apiKey = apiKey;
    this.fetch = fetchImpl;
  }

  async completeJson({ systemPrompt, userPrompt }) {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const text =
          this.provider === "gemini"
            ? await this.callGemini(systemPrompt, userPrompt)
            : this.provider === "openai"
              ? await this.callOpenAI(systemPrompt, userPrompt)
              : await this.callAnthropic(systemPrompt, userPrompt);

        return extractJson(text);
      } catch (err) {
        const isTransient = /\((429|500|502|503|504)\)/.test(err.message);
        if (!isTransient || attempt === maxAttempts) throw err;
        await new Promise((r) => setTimeout(r, attempt * 1500));
      }
    }
  }

  async callGemini(systemPrompt, userPrompt) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const res = await this.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: "application/json",
        },
      }),
    });
    if (!res.ok) {
      throw new Error(`Gemini API failed (${res.status}): ${await res.text()}`);
    }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Gemini returned an empty response.");
    return text;
  }

  async callOpenAI(systemPrompt, userPrompt) {
    const res = await this.fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`OpenAI API failed (${res.status}): ${await res.text()}`);
    }
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error("OpenAI returned an empty response.");
    return text;
  }

  async callAnthropic(systemPrompt, userPrompt) {
    const res = await this.fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 4096,
        temperature: 0.2,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
      }),
    });
    if (!res.ok) {
      throw new Error(`Anthropic API failed (${res.status}): ${await res.text()}`);
    }
    const data = await res.json();
    const text = data.content?.find((c) => c.type === "text")?.text;
    if (!text) throw new Error("Anthropic returned an empty response.");
    return text;
  }
}
