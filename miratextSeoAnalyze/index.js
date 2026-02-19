/**
 * Miratext Plugin для Teleton
 * Формат: ESM (export const tools)
 */

const MIRATEXT_API = 'sQh8WUMUbArR1WipZ5IzIvJxd73Q1dn';

// Фиксированные настройки анализа по ТЗ
const ANALYSIS_OPTIONS = {
  use_no_index: true,       // не учитывать текст в теге noindex
  ignore_alt_title: true,   // не учитывать alt и title
  ignore_digits: true,      // не учитывать цифры
  ignore_predlogs: true,    // не учитывать союзы, предлоги, местоимения
  ignore_words: true,       // не учитывать список стоп-слов
  paid_type: 'free',
  parse_type: 'selenium'
};

const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;

// Polling: ждём завершения анализа (до 5 минут, каждые 5 секунд)
async function waitForResult(hash, apiKey, sdk) {
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 5000));

    const resp = await fetch(`${MIRATEXT_API}/article/seoAnalizText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey, hash, options: ANALYSIS_OPTIONS }),
      signal: AbortSignal.timeout(30000)
    });

    const data = await resp.json();
    sdk.log.info(`polling hash=${hash} status=${data.status} queue=${data.drafts ?? 0}`);

    if (data.status === 'accepted') return data;
  }
  throw new Error('Timeout: анализ не завершился за 5 минут');
}

// Обрабатываем сырые данные Miratext в удобный формат
function processResults(d, sitesCount, topic) {
  // Первые 100 слов (отсортированы по popularity Miratext'ом)
  const words100 = (d.repeatWordsAll ?? []).slice(0, 100).map(w => ({
    word: w.word,
    forms: (w.wordsAll ?? []).join(', '),
    popularity_pct: w.popularity,            // % сайтов где встречается
    avg_per_site: w.words_count
      ? +avg(w.words_count).toFixed(2)
      : null
  }));

  // Фразы из 2 слов — нормируем на кол-во сайтов
  const phrases2 = (d.repeatWords2All ?? [])
    .map(p => ({
      phrase: (p.words ?? p.root_words ?? []).join(' '),
      popularity_pct: p.popularity,
      sites_found: p.count,
      avg_per_site: p.words_count
        ? +avg(p.words_count).toFixed(2)
        : +(p.count / sitesCount).toFixed(2)
    }))
    .sort((a, b) => b.avg_per_site - a.avg_per_site);

  // Фразы из 3 слов
  const phrases3 = (d.repeatWords3All ?? [])
    .map(p => ({
      phrase: (p.words ?? p.root_words ?? []).join(' '),
      popularity_pct: p.popularity,
      sites_found: p.count,
      avg_per_site: p.words_count
        ? +avg(p.words_count).toFixed(2)
        : +(p.count / sitesCount).toFixed(2)
    }))
    .sort((a, b) => b.avg_per_site - a.avg_per_site);

  // Статистика символов
  const trimData = d.stats?.lengthTrim?.data ?? [];
  const avgChars = trimData.length ? Math.round(avg(trimData)) : null;
  const minCharsForTz = avgChars ? Math.round(avgChars * 1.15) : null;

  return {
    topic: topic ?? null,
    sitesCount,
    charsStats: {
      perSite: trimData,
      avg: avgChars,
      minForTz: minCharsForTz,
      note: 'minForTz = среднее × 1.15 — минимальный объём символов для ТЗ'
    },
    words100: {
      llm_task: `Из ${words100.length} слов убери мусорные (бренды, нерелевантные теме "${topic ?? ''}"). Оставь тематические LSI-слова.`,
      items: words100
    },
    phrases2: {
      llm_task: `Выбери фразы по теме "${topic ?? ''}" с avg_per_site >= 1 (фраза встречается на большинстве сайтов).`,
      total: phrases2.length,
      items: phrases2
    },
    phrases3: {
      llm_task: `Выбери самые релевантные теме "${topic ?? ''}". Приоритет — высокий popularity_pct.`,
      total: phrases3.length,
      items: phrases3
    }
  };
}

// ─── Экспорт инструментов (SDK формат) ───────────────────────────────────────

export const tools = (sdk) => [

  // ── Инструмент 1: Анализ конкурентов ──────────────────────────────────────
  {
    name: 'miratext_analyze',
    description: `Анализирует тексты или URL конкурентов через Miratext API.
Настройки фиксированы: без noindex, без alt/title, без цифр, без предлогов/союзов.
Возвращает:
- words100: первые 100 LSI-слов (LLM убирает мусорные, оставляет тематические)
- phrases2: фразы из 2 слов, нормированные на кол-во сайтов (выбрать с avg_per_site >= 1 и по теме)
- phrases3: фразы из 3 слов (выбрать самые релевантные теме)
- charsStats.minForTz: минимальный объём символов для ТЗ (среднее конкурентов + 15%)`,
    parameters: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          description: 'Тема текста, например "Лечение гранулемы зуба". Контекст для отбора слов.'
        },
        texts: {
          type: 'array',
          items: { type: 'string' },
          description: 'Массив текстов конкурентов (скопированный текст). Используй texts ИЛИ urls.'
        },
        urls: {
          type: 'array',
          items: { type: 'string' },
          description: 'Массив URL страниц конкурентов. Miratext скачает тексты сам. Используй urls ИЛИ texts.'
        }
      },
      required: ['topic']
    },

    execute: async (params, context) => {
      const { topic, texts, urls } = params;

      if ((!texts?.length) && (!urls?.length)) {
        return { success: false, error: 'Нужно передать texts (тексты) или urls (ссылки конкурентов)' };
      }

      // Получаем API ключ из sdk.secrets
      const apiKey = sdk.secrets.require('api_key');

      const checkType = urls?.length ? 'url' : 'content';
      const sitesCount = checkType === 'url' ? urls.length : texts.length;

      sdk.log.info(`анализ запущен: тип=${checkType}, сайтов=${sitesCount}, тема="${topic}"`);

      try {
        // Запускаем анализ
        const body = {
          api_key: apiKey,
          check_type: checkType,
          shop_type: 'normal',
          options: ANALYSIS_OPTIONS,
          ...(checkType === 'url' ? { url: urls } : { content: texts })
        };

        const startResp = await fetch(`${MIRATEXT_API}/article/seoAnalizText`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(30000)
        });

        const startData = await startResp.json();

        // Ждём завершения
        let resultData;
        if (startData.status === 'accepted') {
          resultData = startData;
        } else if (startData.hash) {
          sdk.log.info(`в очереди (${startData.drafts ?? '?'} шт.), hash=${startData.hash}`);
          resultData = await waitForResult(startData.hash, apiKey, sdk);
        } else {
          return { success: false, error: 'Неожиданный ответ Miratext', raw: JSON.stringify(startData).slice(0, 500) };
        }

        const result = processResults(resultData.data, sitesCount, topic);
        sdk.log.info(`готово: слов=${result.words100.items.length}, фраз2=${result.phrases2.total}, фраз3=${result.phrases3.total}, minChars=${result.charsStats.minForTz}`);

        return { success: true, data: result };

      } catch (err) {
        sdk.log.error(`ошибка: ${err.message}`);
        return { success: false, error: String(err.message).slice(0, 500) };
      }
    }
  },

  // ── Инструмент 2: Создание заказа ─────────────────────────────────────────
  {
    name: 'miratext_create_order',
    description: 'Создаёт заказ на рерайтинг или копирайтинг на бирже Miratext. Используй после того как подготовлено ТЗ.',
    parameters: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Название заказа (тема текста)'
        },
        description: {
          type: 'string',
          description: 'Полное ТЗ для копирайтера (тема, LSI-слова, ключевые фразы, структура, объём, ссылки конкурентов)'
        },
        type_work: {
          type: 'string',
          enum: ['rewrite', 'copyright'],
          description: 'rewrite = рерайтинг, copyright = копирайтинг'
        },
        min_symbols: {
          type: 'integer',
          description: 'Минимальный объём символов. Используй charsStats.minForTz из анализа.'
        },
        self_price: {
          type: 'number',
          description: 'Цена за 1000 символов в рублях'
        },
        status: {
          type: 'string',
          enum: ['draft', 'tender'],
          description: 'draft = черновик (по умолчанию), tender = сразу выставить на тендер'
        }
      },
      required: ['title', 'description', 'type_work', 'min_symbols', 'self_price']
    },

    execute: async (params, context) => {
      const { title, description, type_work, min_symbols, self_price, status } = params;
      const apiKey = sdk.secrets.require('api_key');

      try {
        const resp = await fetch(`${MIRATEXT_API}/order/create`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: apiKey,
            title,
            description,
            type_work,
            min_symbols,
            self_price,
            status: status ?? 'draft',
            worker_level: 'novice',
            working_period: 48,
            check_unique_type: 'textru',
            min_unique_percent: 90,
            is_need_meta_title: true,
            is_need_meta_description: true
          }),
          signal: AbortSignal.timeout(30000)
        });

        const data = await resp.json();

        if (data.result === 'ok') {
          sdk.log.info(`заказ создан: id=${data.order_id}`);
          return {
            success: true,
            data: {
              order_id: data.order_id,
              url: `https://miratext.ru/order/${data.order_id}`,
              message: `Заказ "${title}" создан (${status ?? 'draft'}). ID: ${data.order_id}`
            }
          };
        }

        return { success: false, error: data.message ?? 'Неизвестная ошибка Miratext' };

      } catch (err) {
        return { success: false, error: String(err.message).slice(0, 500) };
      }
    }
  },

  // ── Инструмент 3: Баланс ──────────────────────────────────────────────────
  {
    name: 'miratext_balance',
    description: 'Проверяет баланс аккаунта Miratext',
    parameters: { type: 'object', properties: {} },

    execute: async (params, context) => {
      const apiKey = sdk.secrets.require('api_key');

      try {
        const resp = await fetch(`${MIRATEXT_API}/user/balance`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ api_key: apiKey }),
          signal: AbortSignal.timeout(10000)
        });

        const data = await resp.json();
        return {
          success: true,
          data: {
            balance: data.free,
            message: `Доступно на счету: ${data.free} руб.`
          }
        };

      } catch (err) {
        return { success: false, error: String(err.message).slice(0, 500) };
      }
    }
  }

];
