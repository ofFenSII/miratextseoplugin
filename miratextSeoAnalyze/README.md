# miratext

Анализ текстов конкурентов через Miratext для составления SEO ТЗ копирайтеру.

| Tool | Описание |
|------|----------|
| `miratext_analyze` | Анализирует тексты или URL конкурентов, возвращает LSI-слова, фразы 2/3 слова и минимальный объём для ТЗ |
| `miratext_create_order` | Создаёт заказ на рерайтинг или копирайтинг на бирже Miratext |
| `miratext_balance` | Проверяет баланс аккаунта Miratext |

## Install

```bash
cp -r plugins/miratext ~/.teleton/plugins/
```

Затем укажите API ключ (получить на miratext.ru → Личный кабинет → Настройки → API):

```bash
/plugin set miratext api_key ВАШ_КЛЮЧ
```

Перезапустите Teleton:
```bash
teleton start
```

Проверьте что плагин загрузился — в консоли должна появиться строка:
```
Plugin "miratext": 3 tools registered
```

## Usage examples

```
Проанализируй тексты конкурентов по теме "Лечение гранулемы зуба": [тексты]

Проанализируй URL конкурентов по теме "Имплантация зубов":
https://site1.ru/implantaciya, https://site2.ru/zubnye-implant

Какой у меня баланс на Miratext?

Создай заказ на рерайтинг "Лечение гранулемы зуба", 5000 символов, цена 50 руб/1000
```

## Parameters

### miratext_analyze

| Параметр | Тип | Обязательный | Описание |
|----------|-----|:---:|---------|
| topic | string | ✅ | Тема текста |
| texts | string[] | — | Тексты конкурентов (либо texts, либо urls) |
| urls | string[] | — | URL страниц конкурентов |

### miratext_create_order

| Параметр | Тип | Обязательный | Описание |
|----------|-----|:---:|---------|
| title | string | ✅ | Название заказа |
| description | string | ✅ | ТЗ для копирайтера |
| type_work | string | ✅ | `rewrite` или `copyright` |
| min_symbols | integer | ✅ | Минимальный объём символов |
| self_price | number | ✅ | Цена за 1000 символов (руб.) |
| status | string | — | `draft` (по умолчанию) или `tender` |
