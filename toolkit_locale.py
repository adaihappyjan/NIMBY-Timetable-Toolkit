"""Offline presentation localization. Never translate identifiers or save data."""
from __future__ import annotations

from functools import lru_cache
import json
import os
import sys
from pathlib import Path
import re

ROOT=Path(__file__).resolve().parent
SUPPORTED=('en','zh-CN')
# API keys stay unchanged. These fields contain application-owned prose only.
DISPLAY_FIELDS=frozenset(('last_error','message','detail','reason','readonly_reason','error','warning','warnings',
    'errors','notes','hint','help','description','action','title','recommendation',
    'limitations','risks','summary','label','note','post_load_note','scope','problem'))
DATA_FIELDS=frozenset(('name','path','source','output','filename','save','export',
    'line_name','station_name','train_name','schedule_name','project','id','code',
    'text','script','content','svg','track_types','mod_tracks','geojson','coordinates','url','download_url'))


def normalize_language(value):
    """Map a locale to an available translation. English is the fallback."""
    code = str(value).strip().lower().replace("_", "-").split(".")[0].split("@")[0]
    return "zh-CN" if code.split("-")[0] == "zh" else "en"


def language_preference(value):
    if value is None or value == "auto":
        return "auto"
    return normalize_language(value)


def system_language():
    """Use Windows display language, independent of the regional date/number format."""
    try:
        if sys.platform == "win32":
            import ctypes
            lang_id = ctypes.windll.kernel32.GetUserDefaultUILanguage()
            # PRIMARYLANGID is the low ten bits. LANG_CHINESE covers all regions.
            return "zh-CN" if (lang_id & 0x3ff) == 0x04 else "en"
        for key in ("LC_ALL", "LC_MESSAGES", "LANGUAGE", "LANG"):
            if os.environ.get(key):
                return normalize_language(os.environ[key].split(":")[0])
    except (AttributeError, OSError, TypeError, ValueError):
        pass
    return "en"


def resolve_language(preference):
    value = language_preference(preference)
    return system_language() if value == "auto" else value


@lru_cache(maxsize=1)
def messages():
    return json.loads((ROOT/'web/locales/messages.en.json').read_text('utf-8'))


@lru_cache(maxsize=1)
def patterns():
    result=[]
    for source,target in messages().items():
        parts=re.split(r'(\{\{\d+\}\})',source)
        if len(parts)==1 or len(re.findall(r'[\u3400-\u9fff]',source))<4:continue
        regex=''.join('(.*?)' if re.fullmatch(r'\{\{\d+\}\}',p) else re.escape(p) for p in parts)
        result.append((len(source),re.compile('^'+regex+'$',re.DOTALL),target))
    return sorted(result,key=lambda row:row[0],reverse=True)


def translate_message(text,language='en'):
    if language!='en' or not isinstance(text,str):return text
    if text in messages():return messages()[text]
    diagnostic = re.match(r'^\[[A-Z]+(?:-[A-Z]+)?\] ', text)
    if diagnostic:
        return diagnostic[0] + translate_message(text[diagnostic.end():], language)
    if not re.search(r'[\u3400-\u9fff]',text):return text
    for _,pattern,target in patterns():
        match=pattern.fullmatch(text)
        if match:
            return re.sub(r'\{\{(\d+)\}\}',lambda m:match.group(int(m[1])+1),target)
    # Unknown messages remain intact rather than translating arbitrary player data.
    return text


def localize_payload(payload,language='en',field='',capability=False):
    if language!='en':return payload
    if isinstance(payload,dict):
        return {k:(v if k in DATA_FIELDS and not (capability and k=='name') else
                   localize_payload(v,language,k,capability or k=='capabilities')) for k,v in payload.items()}
    if isinstance(payload,list):return [localize_payload(v,language,field,capability) for v in payload]
    if isinstance(payload,str) and (field in DISPLAY_FIELDS or capability):return translate_message(payload,language)
    return payload
