// PROTOCOL AI 설명 기능. 현재 비활성화되어 있습니다.
// 다시 켜려면 protocol.html의 AI CSS, AI 패널, 이 스크립트 주석을 해제하고 아래 DISABLED return을 제거하세요.
(function () {
  return; // DISABLED
  const MODEL_F16 = "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";
  const MODEL_F32 = "Qwen2.5-0.5B-Instruct-q4f32_1-MLC";
  const WEBLLM_CDN = "https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.86/+esm";
  const TRANSFORMERS_CDN = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/+esm";
  const WASM_MODEL = "onnx-community/Qwen2.5-0.5B-Instruct";

  const statusEl = document.getElementById("aiStatus");
  const outputEl = document.getElementById("aiOutput");
  const progressWrap = document.getElementById("aiProgress");
  const progressBar = document.getElementById("aiProgressBar");
  const progressText = document.getElementById("aiProgressText");

  let enginePromise = null;
  let explainSeq = 0;

  function setStatus(text) {
    if (statusEl) statusEl.textContent = text;
  }

  function setOutput(text) {
    if (outputEl) outputEl.textContent = text;
  }

  function setProgress(visible, ratio, text) {
    if (!progressWrap) return;
    progressWrap.hidden = !visible;
    if (progressBar) progressBar.style.width = `${Math.max(0, Math.min(100, Math.round((ratio || 0) * 100)))}%`;
    if (progressText) progressText.textContent = text || "";
  }

  const SENSITIVE_KEY = /^(imei|imsi|rsn|devno|vendor_devno)$/i;

  function maskIdentifier(value) {
    const text = String(value || "").replace(/\s+/g, "");
    if (!text) return "";
    return `${text.slice(0, 4)}...`;
  }

  function isSensitiveKey(key) {
    return SENSITIVE_KEY.test(String(key || "").trim());
  }

  function maskDetailForAi(detail) {
    if (!detail) return detail;
    return {
      meterValue: detail.meterValue,
      sentAt: detail.sentAt,
      rows: (detail.rows || []).map((row) => {
        if (!isSensitiveKey(row.key)) {
          return { key: row.key, raw: row.raw, parsed: row.parsed };
        }
        return {
          key: row.key,
          raw: maskIdentifier(row.raw),
          parsed: maskIdentifier(row.parsed)
        };
      })
    };
  }

  function getSensitiveValues(detail) {
    return (detail.rows || [])
      .filter((row) => isSensitiveKey(row.key))
      .flatMap((row) => [row.raw, row.parsed])
      .map((value) => String(value || "").replace(/\s+/g, ""))
      .filter((value) => value.length > 4);
  }

  function containsRawIdentifier(text, detail) {
    const haystack = String(text || "").replace(/\s+/g, "");
    return getSensitiveValues(detail).some((value) => haystack.includes(value));
  }

  function getMaskedIdentityLine(detail) {
    const labels = {
      imei: "IMEI",
      imsi: "IMSI",
      rsn: "RSN",
      devno: "RSN",
      vendor_devno: "RSN"
    };
    const parts = [];
    (detail.rows || []).forEach((row) => {
      const key = String(row.key || "").trim().toLowerCase();
      if (!labels[key]) return;
      const masked = maskIdentifier(row.parsed || row.raw);
      if (masked) parts.push(`${labels[key]} ${masked}`);
    });
    return parts.length ? `식별 정보는 ${parts.join(", ")}로 가렸습니다.` : "";
  }

  function pickInterestingRows(rows) {
    const keys = [
      "header", "type", "imei", "devVolt", "rsrp", "rsrq", "snr", "rssi",
      "meterStatus", "msrStdValue", "devTemp", "tempValue"
    ];
    const picked = [];
    keys.forEach((key) => {
      const row = rows.find((item) => item.key === key);
      if (row) picked.push(`${row.key}: ${row.parsed}`);
    });
    const failRows = rows
      .filter((item) => /이상|실패|알 수 없음|누수|역류|과부하|저전압/.test(item.parsed))
      .slice(0, 8)
      .map((item) => `${item.key}: ${item.parsed}`);
    return [...new Set([...picked, ...failRows])].join("\n");
  }

  function getMeterValue(detail) {
    if (detail.meterValue) return detail.meterValue;
    const meterRow = (detail.rows || []).find((row) => row.key === "msrStdValue");
    return (meterRow && meterRow.parsed) || "";
  }

  function buildPrompt(detail) {
    return [
      "다음 요약을 새로운 사실 없이 자연스러운 한국어 4문장으로 다시 쓰세요.",
      "질문하지 말고, 설명만 하세요.",
      "",
      fallbackExplain(detail)
    ].join("\n");
  }

  function compact(value) {
    return String(value || "").replace(/\s+/g, "");
  }

  function getIssueRows(detail) {
    return (detail.rows || []).filter((row) => /이상|누수|역류|과부하|저전압|알 수 없음/.test(row.parsed));
  }

  function isUsableExplanation(text, detail) {
    if (!text) return false;
    if (/1문장|2문장|무엇인가요|확인해 주세요|\?/.test(text)) return false;
    if ((text.match(/\n/g) || []).length > 4) return false;
    if ((text.match(/^- /gm) || []).length > 2) return false;
    if (!/검침|포맷|전송/.test(text)) return false;

    const meter = getMeterValue(detail);
    if (meter && !compact(text).includes(compact(meter))) return false;
    if (detail.sentAt && !compact(text).includes(compact(detail.sentAt))) return false;

    const issueRows = getIssueRows(detail);
    if (issueRows.length) {
      const mentioned = issueRows.some((row) => text.includes(row.key) || compact(text).includes(compact(row.parsed)));
      if (!mentioned) return false;
      const deniedIssue = issueRows.some((row) => {
        const key = row.key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`${key}["']?\\s*(가|이)?\\s*(없|확인되지)`).test(text);
      });
      if (deniedIssue) return false;
    }

    const korean = (text.match(/[가-힣]/g) || []).length;
    const commas = (text.match(/,/g) || []).length;
    return korean >= 30 && commas < 8 && text.length < 700;
  }

  function fallbackExplain(detail) {
    const formatRow = (detail.rows || []).find((row) => row.key === "header");
    const issues = getIssueRows(detail)
      .slice(0, 4)
      .map((row) => `${row.key} ${row.parsed}`);

    const identityLine = getMaskedIdentityLine(detail);
    const lines = [
      `이 데이터는 ${formatRow ? formatRow.parsed : "확인된 포맷"}으로 해석되었습니다.`,
      identityLine,
      getMeterValue(detail) ? `검침 결과는 ${getMeterValue(detail)}입니다.` : "검침 값은 확인되지 않았습니다.",
      detail.sentAt ? `전송 시간은 ${detail.sentAt}입니다.` : "전송 시간은 확인되지 않았습니다."
    ].filter(Boolean);
    if (issues.length) {
      lines.push(`눈에 띄는 항목은 ${issues.join(", ")}입니다.`);
    } else {
      lines.push("표에서 바로 보이는 검침 이상 문구는 없습니다.");
    }
    return lines.join(" ");
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function installModelFetchRetry() {
    if (window.__protocolAiFetchPatched) return;
    window.__protocolAiFetchPatched = true;

    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : (input && input.url) || "";
      const shouldRetry = /huggingface\.co|hf\.co|github\.com|jsdelivr\.net/.test(url);
      let lastResponse = null;
      let lastError = null;

      for (let attempt = 0; attempt < (shouldRetry ? 5 : 1); attempt += 1) {
        const controller = shouldRetry ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 30000) : null;
        try {
          lastResponse = await originalFetch(input, controller ? { ...(init || {}), signal: controller.signal } : init);
          if (lastResponse.ok || !shouldRetry) return lastResponse;
        } catch (error) {
          lastError = error;
          if (!shouldRetry) throw error;
        } finally {
          if (timer) clearTimeout(timer);
        }
        await wait(400 * (attempt + 1));
      }

      if (lastResponse) return lastResponse;
      throw lastError;
    };

    Cache.prototype.add = async function (request) {
      let lastError = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          const response = await fetch(request);
          if (!response.ok) {
            throw new Error("모델 파일을 받지 못했습니다.");
          }
          await this.put(request, response.clone());
          return;
        } catch (error) {
          lastError = error;
          await wait(400 * (attempt + 1));
        }
      }
      throw lastError;
    };
  }

  async function createWebGpuEngine() {
    if (!navigator.gpu) {
      throw new Error("WebGPU를 사용할 수 없습니다.");
    }

    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      throw new Error("사용 가능한 GPU를 찾지 못했습니다.");
    }

    const useF16 = adapter.features && adapter.features.has("shader-f16");
    const modelId = useF16 ? MODEL_F16 : MODEL_F32;
    const webllm = await import(WEBLLM_CDN);

    const create = (id) => webllm.CreateMLCEngine(id, {
      initProgressCallback: (report) => {
        setProgress(true, report.progress || 0, report.text || "모델 준비 중");
      }
    });

    try {
      const engine = await create(modelId);
      return {
        kind: "webgpu",
        generate: async (messages) => {
          const reply = await engine.chat.completions.create({
            messages,
            temperature: 0.2,
            max_tokens: 280
          });
          return reply.choices?.[0]?.message?.content?.trim() || "";
        }
      };
    } catch (error) {
      if (modelId !== MODEL_F16) throw error;
      const engine = await create(MODEL_F32);
      return {
        kind: "webgpu",
        generate: async (messages) => {
          const reply = await engine.chat.completions.create({
            messages,
            temperature: 0.2,
            max_tokens: 280
          });
          return reply.choices?.[0]?.message?.content?.trim() || "";
        }
      };
    }
  }

  async function createWasmEngine() {
    setProgress(true, 0.05, "GPU를 쓰지 못해 CPU 모델로 준비하는 중");
    const transformers = await import(TRANSFORMERS_CDN);
    const generator = await transformers.pipeline("text-generation", WASM_MODEL, {
      dtype: "q4",
      device: "wasm",
      progress_callback: (report) => {
        if (report && report.progress) {
          setProgress(true, report.progress / 100, report.file || "CPU 모델 준비 중");
        }
      }
    });

    return {
      kind: "wasm",
      generate: async (messages) => {
        const output = await generator(messages, {
          max_new_tokens: 220,
          do_sample: false
        });
        const generated = output?.[0]?.generated_text;
        if (Array.isArray(generated)) {
          return (generated.at(-1)?.content || "").trim();
        }
        return String(generated || "").trim();
      }
    };
  }

  async function getEngine() {
    if (enginePromise) return enginePromise;

    enginePromise = (async () => {
      installModelFetchRetry();
      setStatus("무료 AI 모델을 준비하고 있습니다.");
      setProgress(true, 0.02, "모델 실행 환경을 확인하는 중");

      try {
        return await createWebGpuEngine();
      } catch (error) {
        return await createWasmEngine();
      }
    })();

    try {
      const engine = await enginePromise;
      setProgress(false, 1, "");
      setStatus("Qwen2.5-0.5B · 로그인 없이 이 PC에서 실행");
      return engine;
    } catch (error) {
      enginePromise = null;
      setProgress(false, 0, "");
      throw error;
    }
  }

  async function explain(detail, retried) {
    const seq = ++explainSeq;
    if (!detail) {
      setStatus("파싱 결과가 나오면 여기에 설명이 표시됩니다.");
      setOutput("아직 설명할 해석 결과가 없습니다.");
      return;
    }

    const safeDetail = maskDetailForAi(detail);
    setOutput(fallbackExplain(safeDetail));
    setStatus("파싱 결과로 먼저 요약했습니다. AI가 문장을 다듬는 중");
    try {
      const engine = await getEngine();
      if (seq !== explainSeq) return;

      setStatus("해석 결과를 설명하는 중");
      const text = await Promise.race([
        engine.generate([
          {
            role: "system",
            content: "당신은 수도 원격검침 데이터를 짧고 쉽게 설명하는 도우미입니다. 한국어로만 답합니다. IMEI, IMSI, RSN은 가려진 값만 사용합니다."
          },
          { role: "user", content: buildPrompt(safeDetail) }
        ]),
        new Promise((_, reject) => setTimeout(() => reject(new Error("AI 설명 생성 시간이 초과되었습니다.")), 60000))
      ]);

      if (seq !== explainSeq) return;
      const usable = isUsableExplanation(text, safeDetail) && !containsRawIdentifier(text, detail);
      setOutput(usable ? text : `${fallbackExplain(safeDetail)} AI 설명이 파싱 결과와 맞지 않아, 해석 결과만으로 요약했습니다.`);
      setStatus("Qwen2.5-0.5B · 로그인 없이 이 PC에서 실행");
    } catch (error) {
      if (seq !== explainSeq) return;
      const message = error && error.message ? error.message : String(error);
      if (!retried && /disposed|Instance reference|GPUBuffer|WebGPU/i.test(message)) {
        enginePromise = null;
        return explain(detail, true);
      }
      setOutput(`${fallbackExplain(safeDetail)} 브라우저 AI를 시작하지 못해, 해석 결과만으로 요약했습니다.`);
      setStatus(message || "AI 설명을 시작하지 못했습니다.");
    }
  }

  document.addEventListener("protocol-parsed", (event) => {
    explain(event.detail);
  });

  setStatus("파싱 결과가 나오면 여기에 설명이 표시됩니다.");
  setOutput("아직 설명할 해석 결과가 없습니다.");
})();
