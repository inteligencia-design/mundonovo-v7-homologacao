#!/usr/bin/env python3
"""Coleta RSS pública, sem scraping de matérias nem análise inventada."""
import os
import time
from concurrent.futures import ThreadPoolExecutor
import unicodedata
from difflib import SequenceMatcher
import html
from zoneinfo import ZoneInfo
import urllib.error
import datetime as dt, email.utils, hashlib, json, pathlib, re, urllib.parse, urllib.request, xml.etree.ElementTree as ET
ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=ROOT/"data"/"market-news.json"
NOW=dt.datetime.now(dt.timezone.utc)
TOPICS=[
 ("Mercado Financeiro Global","(stock markets OR Wall Street OR investors OR Berkshire Hathaway OR Federal Reserve OR financial markets) (site:reuters.com OR site:apnews.com OR site:cnbc.com OR site:berkshirehathaway.com)","en"),
 ("Mercado Financeiro Global","(mercado financeiro OR bolsas mundiais OR Wall Street OR investidores OR Berkshire Hathaway) (site:cnnbrasil.com.br OR site:valor.globo.com OR site:infomoney.com.br OR site:agenciabrasil.ebc.com.br)","pt"),
 ("Aviação","(aviação OR companhias aéreas OR aeroportos OR QAV) (combustível OR preço OR investimento OR demanda OR carga OR regulação) (site:gov.br OR site:agenciabrasil.ebc.com.br OR site:panrotas.com.br OR site:valor.globo.com)","pt"),
 ("Aviação","(sustainable aviation fuel OR SAF OR jet fuel) (price OR supply OR feedstock OR mandate OR production) (site:iata.org OR site:icao.int OR site:reuters.com OR site:eia.gov)","en"),
 ("Aviação","(airline OR aviation OR air cargo) (fuel costs OR freight OR demand OR capacity OR investment) (site:reuters.com OR site:iata.org OR site:icao.int)","en"),
 ("Conflitos Internacionais","(war OR armed conflict OR ceasefire OR geopolitical tensions) (Ukraine OR Russia OR Middle East OR Sudan OR Taiwan)","en"),
 ("Conflitos Internacionais","(Red Sea OR Strait of Hormuz OR sanctions OR maritime blockade) (conflict OR tensions OR shipping OR war)","en"),
 ("Conflitos Internacionais","(guerra OR conflito armado OR cessar-fogo OR tensões geopolíticas OR sanções internacionais) (Ucrânia OR Rússia OR Oriente Médio OR Sudão OR Taiwan OR Irã)","pt"),
 ("Conflitos Internacionais","(guerra OR conflicto armado OR alto el fuego OR sanciones internacionales) (Ucrania OR Rusia OR Oriente Medio OR Sudán)","es"),
 ("Economia Brasileira","(Fazenda OR Copom OR Selic OR IPCA OR PIB OR risco fiscal OR dívida pública OR dólar) (site:agenciabrasil.ebc.com.br OR site:gov.br OR site:bcb.gov.br OR site:ibge.gov.br OR site:valor.globo.com)","pt"),
 ("Economia Brasileira","Brazil (real OR fiscal OR central bank OR finance minister OR inflation OR interest rates) (site:reuters.com OR site:imf.org)","en"),
 ("Economia Brasileira","(Federal Reserve OR Fed OR juros americanos) (dólar OR real OR Brasil) (site:agenciabrasil.ebc.com.br OR site:valor.globo.com)","pt"),
 ("Óleo de palma","palm oil (MPOB OR Malaysia OR Bursa Malaysia) (site:bernama.com OR site:theedgemalaysia.com OR site:mpob.gov.my)","en"),
 ("Óleo de palma","palm oil (Indonesia OR China OR India) (site:reuters.com OR site:antaranews.com OR site:business-standard.com)","en"),
 ("Soja","soybeans OR soybean oil (site:reuters.com OR site:usda.gov OR site:ams.usda.gov)","en"),
 ("Soja","soja safra exportações (site:gov.br OR site:conab.gov.br OR site:canalrural.com.br)","pt"),
 ("Soja","soja aceite molienda exportaciones (site:bcr.com.ar OR site:bolsadecereales.com OR site:lanacion.com.ar)","es"),
 ("Biodiesel","biodiesel Indonesia (B40 OR B50 OR palm oil) (site:antaranews.com OR site:reuters.com OR site:esdm.go.id)","en"),
 ("Biodiesel","biodiesel mistura produção (site:gov.br OR site:canalrural.com.br)","pt"),
 ("Biodiesel","biodiesel biofuels (site:eia.gov OR site:epa.gov OR site:reuters.com OR site:europa.eu)","en"),
 ("Logística","(shipping OR freight OR port) (site:reuters.com OR site:maersk.com OR site:drewry.co.uk)","en"),
 ("Logística","portos frete exportações (site:gov.br OR site:portosdoparana.pr.gov.br)","pt"),
 ("Câmbio","(dollar OR exchange rate OR currencies) (site:reuters.com OR site:federalreserve.gov OR site:ecb.europa.eu)","en"),
 ("Câmbio","dólar câmbio Banco Central (site:agenciabrasil.ebc.com.br OR site:bcb.gov.br OR site:valor.globo.com)","pt"),
 ("Petróleo","(Brent OR crude oil) (site:reuters.com OR site:eia.gov OR site:opec.org)","en"),
 ("Comércio exterior","(China OR India) (imports OR tariffs OR trade) (site:reuters.com OR site:business-standard.com OR site:chinadaily.com.cn)","en"),
 ("Comércio exterior","(European Union OR EU) (trade OR imports OR tariffs) (site:reuters.com OR site:ec.europa.eu)","en"),
 ("Comércio exterior","exportaciones agroindustriales Argentina (site:bcr.com.ar OR site:argentina.gob.ar OR site:lanacion.com.ar)","es"),
]
COUNTRIES={"malásia":["malaysia","malaysian","mpob"],"indonésia":["indonesia","indonesian","gapki"],"china":["china","chinese"],"índia":["india","indian"],"brasil":["brazil","brasil","brazilian"],"estados unidos":["united states","u.s.","usda","federal reserve"],"argentina":["argentina","argentine","argentinian","rosario","ciara-cec","ciara cec","bolsa de cereales"],"união europeia":["european union","eu commission"]}
HIGH=["export ban","tariff hike","supply disruption","port closure","biodiesel mandate","export tax","embargo","sanctions","production cut"]
MED=["export","import","stock","harvest","demand","price","interest rate","freight","policy","forecast","tariff","crop","biodiesel"]

COUNTRIES["união europeia"] += ["european commission","comissão europeia","european central bank","union europea"]
COUNTRIES["estados unidos"] += ["estados unidos","eia","epa"]
HIGH += ["proibição de exportação","corte de produção","embargo","sanções","cierre de puerto","recorte de producción","suba de aranceles","b40","b50"]
HIGH += ["jet fuel shortage","airspace closure","saf mandate","escassez de querosene"]
MED += ["jet fuel","sustainable aviation fuel","air cargo","querosene","combustível sustentável","aviação","exportação","importação","estoque","safra","preço","juros","câmbio","frete","exportaciones","importaciones","cosecha","precios","molienda"]
LOCALES={"en":"hl=en-US&gl=US&ceid=US:en","es":"hl=es-419&gl=AR&ceid=AR:es-419","pt":"hl=pt-BR&gl=BR&ceid=BR:pt-419"}

MARKET_TERMS={
 "Mercado Financeiro Global":r"buffett|berkshire|wall street|stock market|financial market|investor|investidor|mercado financeiro|bolsas?|federal reserve|ações|a[cç][õo]es|s&p 500|nasdaq|dow jones",
 "Aviação":r"avia[cç][aã]o|a[eé]re[ao]s?|aeroport|airline|aviation|air cargo|air freight|jet fuel|\\bqav\\b|\\bsaf\\b|probioqav|querosene|aircraft",
 "Conflitos Internacionais":r"\bwar\b|\bguerra\b|conflict|conflit|ceasefire|cessar.fogo|alto el fuego|geopol[ií]tic|sanction|san[cç][õo]|sancion|blockade|bloqueio|tensions|tens[õo]|hostilities|hostilidades|peace talks",
 "Economia Brasileira":r"fazenda|copom|selic|ipca|\\bpib\\b|infla[cç][aã]o|fiscal|d[ií]vida p[uú]blica|d[oó]lar|c[aâ]mbio|juros|banco central|balan[cç]a comercial|reforma tribut[aá]ria|finance minister|central bank|inflation|interest rates|brazilian real",
 "Óleo de palma":r"palm oil|oil palm|óleo de palma|azeite de dendê|\bdendê\b|\bcpo\b|\bmpob\b",
 "Soja":r"\bsoja\b|\bsoy\b|soybeans?|soybean oil|aceite de soja|oleaginosas|oilseeds",
 "Biodiesel":r"biodiesel|biofuels?|biocombust[ií]ve(?:l|is)|biocombustibles?|\bb40\b|\bb50\b",
 "Logística":r"shipping|freight|cargo|\bports?\b|\bportos?\b|puertos?|\bfrete\b|containers?|contêiner|sea transport",
 "Câmbio":r"\bdollar\b|\bdólar\b|exchange rate|\bcâmbio\b|\bcurrencies\b|\bcurrency\b|\bforex\b|federal reserve|banco central",
 "Petróleo":r"crude|\bbrent\b|\bwti\b|\bopec\b|\bpetróleo\b|oil prices?|oil supply|oil demand",
 "Comércio exterior":r"exports?|imports?|tariffs?|trade|exporta|importa|arancel|\btarifas?\b|comércio exterior",
}

def fetch(topic, language):
 q=urllib.parse.quote(topic+" when:7d")
 url=f"https://news.google.com/rss/search?q={q}&{LOCALES[language]}"
 req=urllib.request.Request(url,headers={"User-Agent":"TradingGlobalNews/1.0 (+https://github.com/antoniosilvagc9-design/Mundonovo-global-oils)"})
 with urllib.request.urlopen(req,timeout=22) as resp:
  return ET.fromstring(resp.read(2_000_000))
def feed_summary(node, headline, source):
 raw=html.unescape(node.findtext("description") or "")
 if "<ol" in raw.lower():return None
 plain=" ".join(html.unescape(re.sub(r"<[^>]+>"," ",raw)).split())
 plain=plain.removesuffix(source).strip(" -–")
 if plain.casefold().startswith(headline.casefold()):plain=plain[len(headline):].strip(" -–")
 if len(plain.split())<10 or plain.casefold() in headline.casefold():return None
 return plain[:900]

def parse_date(raw):
 try:return email.utils.parsedate_to_datetime(raw).astimezone(dt.timezone.utc)
 except (TypeError,ValueError,OverflowError):return None
# Pixabay: busca imagens temáticas; a chave fica apenas no GitHub Actions.
PIXABAY_TERMS={
 "Mercado Financeiro Global":"stock exchange financial market",
 "Aviação":"commercial airplane airport",
 "Conflitos Internacionais":"world map diplomacy",
 "Economia Brasileira":"Brazil finance economy currency",
 "Óleo de palma":"oil palm plantation",
 "Soja":"soybean field",
 "Biodiesel":"biofuel agriculture",
 "Logística":"oil tanker ship",
 "Câmbio":"finance currency exchange",
 "Petróleo":"oil refinery",
 "Comércio exterior":"chemical tanker ship",
}
COUNTRY_PHOTOS={
 "c546ab726313b88eda":("France","Bordeaux France","bordeaux|france"),
 "c54095d32cdaf6be41":("Indonesia","Bali Indonesia","bali|indonesia"),
 "6998352077adbeba34":("India","Taj Mahal India","taj.mah[a]?l|india"),
 "d729544ac15e9801e7":("Turkey","Istanbul Turkey","istanbul|turkey|türkiye"),
 "eu-steel-20261116":("Japan","Mount Fuji Japan","fuji|japan"),
 "87f329a7672f9aebd6":("Argentina","Argentina landscape","argentina"),
 "a256550742d83a3538":("Argentina","Argentina Patagonia","argentina"),
 "979b8e2adffd3da896":("Argentina","Buenos Aires Argentina","buenos.aires|argentina"),
}

def photo_identity(photo, category):
 page=photo.get("page","")
 match=re.search(r"-(\d+)/?$",page)
 if not match:return None
 description=(page+" "+photo.get("tags","")).lower()
 if "container" in description:return None
 maritime=(category=="Logística" and not photo.get("illustrative_country")) or (category not in ("Comércio exterior","Aviação") and re.search(r"\b(ship|freighter|cargo|dock|harbour|harbor)\b",description))
 if maritime and (not re.search(r"\btanker\b",description) or re.search(r"\b(truck|aircraft|plane|firefighter)\b",description)):return None
 return match.group(1)

ECONOMY_QUERIES={
 "fiscal":["Brasilia congress architecture","Brasilia government buildings","public finance documents"],
 "markets":["stock exchange trading screen","financial market chart","business district Sao Paulo"],
 "rates":["central bank building","financial calculator documents","bank office"],
 "prices":["supermarket shopping groceries","Brazil retail market","shopping basket"],
 "trade":["Brazil industrial factory","Brazil port aerial","warehouse logistics"],
 "currency":["currency exchange office","US dollar banknotes","Brazilian real banknotes"],
 "general":["Sao Paulo skyline","business meeting office","Brazil commercial buildings"],
}
def economy_theme(item):
 title=((item.get("title_original") or "")+" "+(item.get("title_pt") or "")).lower()
 for theme,pattern in [
  ("fiscal",r"trabuco|fazenda|fiscal|tribut|congresso|d[ií]vida|governo"),
  ("rates",r"selic|copom|juros|central bank|banco central|federal reserve"),
  ("prices",r"ipca|infla|pre[cç]os|consumo"),
  ("markets",r"ibovespa|bolsa|a[cç][oõ]es|investiment"),
  ("trade",r"export|import|ind[uú]stria|com[eé]rcio|pib"),
  ("currency",r"d[oó]lar|c[aâ]mbio|currency|exchange rate")]:
  if re.search(pattern,title):return theme
 return "general"

def economy_visual(photo):
 s=(photo.get("page","")+" "+photo.get("tags","")).lower()
 if re.search(r"banknote|ballots|brazilian money|brazilian real|currency|money|note",s):return "money"
 if re.search(r"chart|graph|trading screen|stock market",s):return "chart"
 if re.search(r"building|architecture|skyline|city|congress",s):return "architecture"
 if re.search(r"office|meeting|business people",s):return "office"
 if re.search(r"supermarket|shopping|groceries",s):return "retail"
 if re.search(r"factory|industrial|warehouse|port",s):return "industry"
 return "other"

def pixabay_images(category, api_key):
 if not api_key:
  return []
 params=urllib.parse.urlencode({
  "key":api_key,"q":PIXABAY_TERMS.get(category,category),
  "image_type":"photo","safesearch":"true","per_page":200,
  "orientation":"horizontal",
 })
 try:
  req=urllib.request.Request("https://pixabay.com/api/?"+params,
      headers={"User-Agent":"TradingGlobalNews/1.0"})
  with urllib.request.urlopen(req,timeout=12) as response:
   data=json.load(response)
  return [{"url":hit["webformatURL"],"page":hit.get("pageURL",""),
           "author":hit.get("user","Pixabay"),"tags":hit.get("tags","") or ""}
          for hit in data.get("hits",[])
          if str(hit.get("webformatURL","")).startswith("https://")]
 except Exception as exc:
  # Nunca registrar a URL da requisição, pois ela contém a chave.
  print("Pixabay indisponível para",category,":",type(exc).__name__,getattr(exc,"code",""))
  return []

def translate_titles(items):
 previous={}
 try:
  previous={n['title_original']:n['title_pt'] for n in json.loads(OUT.read_text(encoding='utf-8'))['news'] if n.get('title_pt')}
 except (OSError,ValueError,KeyError,TypeError): pass
 try:
  summaries={n['id']:n['summary_pt'] for n in json.loads(OUT.read_text(encoding='utf-8'))['news'] if n.get('summary_pt')}
 except (OSError,ValueError,KeyError,TypeError): summaries={}
 for item in items:
  item['summary_pt']=item.get('summary_pt') or summaries.get(item['id'])
  if item.get('language')=='pt' and item.get('summary_original') and not item['summary_pt']:
   item['summary_pt']=item['summary_original']
  item['title_pt']=item['title_original'] if item.get('language')=='pt' else previous.get(item['title_original'])
 for code in ('en','es'):
  pending=[n for n in items if n.get('language','en')==code and (not n['title_pt'] or (n.get('summary_original') and not n.get('summary_pt')))]
  if not pending: continue
  try:
   import argostranslate.package as pkg
   import argostranslate.translate as tr
   def translator():
    langs=tr.get_installed_languages()
    src=next((l for l in langs if l.code==code),None)
    pt=next((l for l in langs if l.code in ('pt_BR','pt-br','pt')),None)
    if src and pt:
     try:return src.get_translation(pt)
     except Exception:return None
    return None
   engine=translator()
   if engine is None:
    pkg.update_package_index()
    packages=pkg.get_available_packages()
    def install(source,targets):
     candidates=[p for p in packages if p.from_code==source and p.to_code in targets]
     if not candidates:return False
     pkg.install_from_path(candidates[0].download())
     return True
    if not install(code,('pt_BR','pt-br','pt')) and code=='es':
     install('es',('en',))
     install('en',('pt_BR','pt-br','pt'))
    engine=translator()
   if engine is None:raise RuntimeError('Modelo indisponível')
   for item in pending:
    try:
     if item.get('summary_original') and not item.get('summary_pt'):
      item['summary_pt']=engine.translate(item['summary_original']).strip()
     if item.get('title_pt'):continue
     title=item['title_original']; suffix=' - '+item['source']
     has_suffix=title.endswith(suffix)
     translated=engine.translate(title[:-len(suffix)] if has_suffix else title).strip()
     if translated:item['title_pt']=translated+(suffix if has_suffix else '')
    except Exception as exc:print('Falha na tradução',code,type(exc).__name__)
  except Exception as exc:print('Argos indisponível',code,type(exc).__name__,str(exc)[:180])
  print('Argos',code,': traduzidas',sum(bool(n.get('title_pt')) for n in pending),'de',len(pending))
 print('Argos: notícias traduzidas',sum(bool(n.get('title_pt')) for n in items),'de',len(items))


def canonical_title(item):
 title=item.get("title_original") or item.get("title_pt") or ""
 source=item.get("source","")
 if source: title=re.sub(r"\s*[-–—]\s*"+re.escape(source)+r"\s*$","",title,flags=re.I)
 title=title.split("|")[0]
 return " ".join(re.findall(r"\w+",unicodedata.normalize("NFKD",title.casefold()).encode("ascii","ignore").decode()))

def deduplicate_news(articles):
 kept=[]; seen=set()
 for item in sorted(articles,key=lambda n:(bool(n.get("context_confirmed")),n.get("source_type")=="Fonte oficial direta",bool(n.get("summary_pt")),n.get("published_at","")),reverse=True):
  title=canonical_title(item)
  if not title or title in seen:continue
  if any(item.get("source")==other.get("source") and abs((dt.datetime.fromisoformat(item["published_at"])-dt.datetime.fromisoformat(other["published_at"])).total_seconds())<=172800 and SequenceMatcher(None,title,canonical_title(other)).ratio()>=.94 for other in kept):continue
  kept.append(item);seen.add(title)
 return kept

PHOTO_COUNTRIES={
 "Brasil":r"brazil|brasil|brasilia|sao paulo|rio de janeiro|brazilian",
 "Malásia":r"malaysia|malaysian|kuala lumpur",
 "Indonésia":r"indonesia|indonesian|jakarta|sumatra|borneo",
 "China":r"china|chinese|beijing|shanghai",
 "Índia":r"india|indian|mumbai|delhi",
 "Argentina":r"argentina|argentine|buenos aires",
 "Estados Unidos":r"united states|usa|american|washington",
 "Ucrânia":r"ukraine|ukrainian|kyiv|kiev",
 "Rússia":r"russia|russian|moscow",
 "Irã":r"iran|iranian|tehran",
 "Taiwan":r"taiwan|taipei",
 "Israel":r"israel|israeli|jerusalem",
 "Sudão":r"sudan|sudanese|khartoum",
}
PHOTO_QUERY={"Brasil":"Brazil","Malásia":"Malaysia","Indonésia":"Indonesia","China":"China","Índia":"India","Argentina":"Argentina","Estados Unidos":"United States","Ucrânia":"Ukraine","Rússia":"Russia","Irã":"Iran","Taiwan":"Taiwan","Israel":"Israel","Sudão":"Sudan"}
def photo_regions(item):
 title=(item.get("title_original","")+" "+(item.get("title_pt") or "")).lower()
 if item["category"]=="Economia Brasileira":return ["Brasil"]
 return [name for name,pattern in PHOTO_COUNTRIES.items() if re.search(pattern+"|"+re.escape(name.lower()),title,re.I)] or [name for name in item.get("regions",[]) if name in PHOTO_COUNTRIES]
def trade_photo_theme(item):
 title=canonical_title(item)
 if re.search(r"chip|semiconductor|semicondutor|inteligencia artificial|\bai\b",title):return ("semiconductor factory","chip|semiconductor|microchip|electronics|wafer")
 if re.search(r"agro|grain|agric|cereal|soja|soy",title):return ("grain export agriculture","grain|agricultur|harvest|soy|wheat|silo|farm")
 if re.search(r"factory|industrial|industria|fabrica|manufactur",title):return ("industrial factory","factory|industr|manufactur|production")
 return ("international trade cargo port","cargo|port|trade|shipping|logistics|freight|container|customs")

AVIATION_THEMES=[
 (r"cargo|freight|carga|logistic|data center",["air cargo loading","airport cargo pallets","airport cargo terminal"],r"cargo|freight|pallet|loading|logistic"),
 (r"fuel|combust|querosene|\bsaf\b|\bqav\b",["commercial aircraft refueling","airport fuel truck","jet fuel airport"],r"refuel|fuel|kerosene|tanker truck"),
 (r"passenger|passageir|travel|viagem|touris",["airport passenger terminal","airliner cabin","airport boarding"],r"passenger|terminal|boarding|cabin|airport"),
 (r"runway|pista|airport|aeroport|terminal",["airport runway","airport terminal architecture"],r"airport|runway|terminal"),
 (r"factory|manufactur|production|fabrica|produ[cç]",["commercial aircraft hangar","airplane maintenance"],r"hangar|maintenance|assembly|factory"),
]
def aviation_theme(item):
 text=" ".join(str(item.get(k) or "") for k in ("title_original","title_pt","summary_original","summary_pt","context_confirmed")).lower()
 for pattern,queries,tags in AVIATION_THEMES:
  if re.search(pattern,text):return queries,tags
 return ["commercial airliner","passenger aircraft airport"],r"airliner|commercial|passenger|airport"
def aviation_allowed(photo,item):
 desc=urllib.parse.unquote(photo.get("page","")+" "+photo.get("tags","")).replace("-"," ").lower()
 if re.search(r"\b(military|fighter|combat|warplane|air force|usaf|navy|army|weapon|bomber|missile|f22|f35|f16|raf|aerial refueling)\b|f\s*(16|22|35)\b",desc):return False
 if not re.search(r"\b(airplane|aircraft|airport|airliner|aviation|plane|runway|air cargo|air freight)\b",desc):return False
 if re.search(r"\b(harbor|harbour|seaport|shipping|maritime|port cranes|ship)\b",desc):return False
 queries,pattern=aviation_theme(item)
 if queries[0]=="commercial aircraft refueling":
  return bool(re.search(r"refuel|fueling|fuelling|fuel truck|tank truck|tank vehicle",desc))
 return bool(re.search(pattern,desc))

def photo_relevant(photo,item):
 description=urllib.parse.unquote(photo.get("page","")+" "+photo.get("tags","")).replace("-"," ").lower()
 regions=photo_regions(item)
 if item["category"]=="Aviação":
  return aviation_allowed(photo,item)
 if item["category"]=="Comércio exterior":
  if not re.search(trade_photo_theme(item)[1],description):return False
  named=[name for name,pattern in PHOTO_COUNTRIES.items() if re.search(pattern,description,re.I)]
  if regions and named and not any(name in regions for name in named):return False
 elif item["category"] in ("Economia Brasileira","Logística"):
  named=[name for name,pattern in PHOTO_COUNTRIES.items() if re.search(pattern,description,re.I)]
  if regions and named and not any(name in regions for name in named):return False
  if item["category"]=="Logística" and not re.search(r"ship|cargo|port|tanker|grain|freight|vessel",description):return False
 elif regions and not any(re.search(PHOTO_COUNTRIES[name],description,re.I) for name in regions):return False
 if item["category"]=="Economia Brasileira":
  theme=economy_theme(item)
  patterns={"fiscal":r"government|congress|brasilia|finance|econom|tax","rates":r"bank|finance|econom|interest","prices":r"market|shopping|food|retail","markets":r"stock|finance|market|exchange","trade":r"port|industry|factory|trade","currency":r"currency|money|banknote|real","general":r"econom|business|finance"}
  if not re.search(patterns[theme],description):return False
 if item["category"]=="Óleo de palma" and not re.search(r"palm|plantation|oil palm",description):return False
 if item["category"]=="Soja" and not re.search(r"soy|soja|soybean",description):return False
 return True


OFFICIAL = (
 ("Banco Central do Brasil", "https://www.bcb.gov.br/api/feed/sitebcb/sitefeeds/atascopom", "Economia Brasileira", "Brasil", "pt", "atom"),
 ("Federal Reserve", "https://www.federalreserve.gov/feeds/press_monetary.xml", "Mercado Financeiro Global", "Estados Unidos", "en", "rss"),
 ("IBGE", "https://servicodados.ibge.gov.br/api/v3/noticias/?qtd=20&tipo=release&destaque=0", "Economia Brasileira", "Brasil", "pt", "json"),
)
ATOM = {"a": "http://www.w3.org/2005/Atom"}

def load_official(url, kind):
 request = urllib.request.Request(url, headers={"User-Agent": "MundoNovoNoticias/1.0"})
 with urllib.request.urlopen(request, timeout=15) as response:
  data = response.read(2_000_000)
 if kind == "json":
  return [
   (item["titulo"], item["link"].replace("http://", "https://", 1),
    dt.datetime.strptime(item["data_publicacao"], "%d/%m/%Y %H:%M:%S").replace(tzinfo=ZoneInfo("America/Sao_Paulo")), item.get("introducao"))
   for item in json.loads(data)["items"]
  ]
 root = ET.fromstring(data)
 if kind == "atom":
  return [
   (node.findtext("a:title", namespaces=ATOM), link.get("href"),
    dt.datetime.fromisoformat(node.findtext("a:published", namespaces=ATOM) or node.findtext("a:updated", namespaces=ATOM)), None)
   for node in root.findall("a:entry", ATOM)
   for link in node.findall("a:link", ATOM)
   if link.get("rel", "alternate") == "alternate" and link.get("href")
  ]
 return [(node.findtext("title"), node.findtext("link"), parse_date(node.findtext("pubDate")), None)
         for node in root.findall("./channel/item")]

def timed_fetch(fetcher, *args):
 started = time.monotonic()
 try:
  return fetcher(*args), None, time.monotonic() - started
 except (OSError, ValueError, TypeError, KeyError, ET.ParseError) as exc:
  return None, type(exc).__name__, time.monotonic() - started

def news_host(url):
 try:
  parts=urllib.parse.urlsplit(url)
  return (parts.hostname or "").lower() if parts.scheme in ("http","https") and not parts.username and not parts.password else ""
 except ValueError:
  return ""

PUBLISHER_FEEDS = {
 "agência brasil": ("agenciabrasil.ebc.com.br", "https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml"),
 "cnn brasil": ("cnnbrasil.com.br", "https://www.cnnbrasil.com.br/feed/"),
 "repórter maceió": ("reportermaceio.com.br", "https://reportermaceio.com.br/feed/"),
 "valor econômico": ("valor.globo.com", "https://valor.globo.com/rss/valor/"),
}
# Links conferidos pelo título na publicação do próprio veículo.
VERIFIED_ARTICLES = {
 "834a48e74c6ac86a21": "https://apnews.com/article/e14dabab1d0cca96a6e87156ead44110",
 "9e5dea185181a12867": "https://www.cnnbrasil.com.br/economia/money/mercado/warren-buffett-e-sepultado-em-omaha-filho-anuncia-homenagem-publica-em-2027/",
}

def headline_key(title):
 return " ".join(re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", html.unescape(title)).casefold()))

def publisher_articles(source, domain, feed_url):
 results={}
 request=urllib.request.Request(feed_url, headers={"User-Agent":"MundoNovoNoticias/1.0"})
 try:
  with urllib.request.urlopen(request,timeout=8) as response:
   root=ET.fromstring(response.read(2_000_000))
 except (OSError,ValueError,ET.ParseError) as exc:
  print("Feed direto indisponível:",source,type(exc).__name__)
  return results
 for node in root.findall("./channel/item"):
  url=(node.findtext("link") or "").strip()
  host=news_host(url)
  pub=parse_date(node.findtext("pubDate"))
  headline=(node.findtext("title") or "").strip()
  title=headline_key(headline)
  if pub and len(title.split())>=4 and url.startswith("https://") and (host==domain or host.endswith("."+domain)) and urllib.parse.urlsplit(url).path.strip("/"):
   results.setdefault((source,title),set()).add((url,pub,headline))
 return results

def publisher_index():
 relevant=[(name,*feed) for name,feed in PUBLISHER_FEEDS.items()]
 with ThreadPoolExecutor(max_workers=4) as pool:
  tasks=[pool.submit(publisher_articles,*entry) for entry in relevant]
  return {key:value for task in tasks for key,value in task.result().items()}

def apply_news_link(item, sources, articles):
 original=item.get("discovery_url") or item.get("url","")
 if news_host(original)!="news.google.com":
  return
 item["discovery_url"]=original
 source=item.get("source","").strip()
 title=(item.get("title_original") or "").removesuffix(" - "+source)
 publisher=sources.get(source.casefold()) or item.get("publisher_url","")
 domain=news_host(publisher)
 if domain and domain!="news.google.com":
  item["publisher_url"]=publisher
 published=dt.datetime.fromisoformat(item["published_at"])
 matches={url for url,date,_ in articles.get((source.casefold(),headline_key(title)),())
          if abs((date-published).total_seconds())<=36*3600}
 direct=VERIFIED_ARTICLES.get(item["id"]) or (item["url"] if item.get("link_kind")=="article" else None)
 if not direct and len(matches)==1:
  direct=next(iter(matches))
 if direct:
  item.update(url=direct,link_kind="article",verification="Link direto conferido na fonte. Texto integral não verificado pelo portal.")
  return

def is_article_link(item):
 url=item.get("url","")
 host=news_host(url)
 return bool(url.startswith("https://") and host not in ("","news.google.com","bing.com","www.bing.com","google.com","www.google.com")
             and item.get("link_kind") not in ("publisher_site","headline_search")
             and urllib.parse.urlsplit(url).path.strip("/"))

def direct_feed_items(articles):
 source_names={"agência brasil":"Agência Brasil","cnn brasil":"CNN Brasil","repórter maceió":"Repórter Maceió","valor econômico":"Valor Econômico"}
 categories=("Óleo de palma","Soja","Biodiesel","Petróleo","Câmbio","Economia Brasileira","Logística","Comércio exterior","Mercado Financeiro Global")
 for (source,_), matches in articles.items():
  for url,pub,title in matches:
   if not NOW-dt.timedelta(days=7)<=pub<=NOW+dt.timedelta(minutes=10):
    continue
   category=next((name for name in categories if re.search(MARKET_TERMS[name],title,re.IGNORECASE)),None)
   if category is None:
    continue
   key=hashlib.sha256(("publisher|"+url).encode()).hexdigest()[:18]
   yield {"id":key,"title_original":title,"title_pt":title,"summary_pt":None,"summary_original":None,
          "source":source_names[source],"url":url,"link_kind":"article","published_at":pub.isoformat(),
          "collected_at":NOW.isoformat(),"regions":["Brasil"] if category=="Economia Brasileira" else ["Global"],
          "category":category,"commodities":[category] if category in ("Óleo de palma","Soja","Petróleo") else [],
          "impact":"Baixo","impact_reason":"Monitoramento informativo; impacto econômico não confirmado",
          "context_confirmed":None,"commercial_analysis":None,"verification":"Link publicado diretamente no RSS do veículo.",
          "language":"pt","source_type":"RSS do veículo"}

def curated_week():
 path=ROOT/"data"/"news-curated-week.json"
 for entry in json.loads(path.read_text(encoding="utf-8")):
  published=dt.datetime.fromisoformat(entry["date"]+"T00:00:00-03:00").astimezone(dt.timezone.utc)
  category=entry["category"]
  url=entry["url"]
  key=hashlib.sha256(("publisher|"+url).encode()).hexdigest()[:18]
  yield {"id":key,"title_original":entry["title"],"title_pt":entry["title"],"summary_pt":None,
         "source":entry["source"],"url":url,"link_kind":"article","published_at":published.isoformat(),
         "published_precision":"date","collected_at":NOW.isoformat(),"regions":entry["regions"],
         "category":category,"commodities":[category] if category in ("Óleo de palma","Soja","Petróleo") else [],
         "impact":entry["impact"],"impact_reason":"Classificação editorial indicativa do tema.",
         "context_confirmed":None,"commercial_analysis":None,"verification":"Endereço direto conferido na fonte.",
         "language":"pt","source_type":"Seleção editorial"}

def main():
 items={};errors=[];publisher_urls={}
 started = time.monotonic()
 with ThreadPoolExecutor(max_workers=6) as pool:
  google = [pool.submit(timed_fetch, fetch, query, language) for _,query,language in TOPICS]
  official = [pool.submit(timed_fetch, load_official, url, kind) for _,url,_,_,_,kind in OFFICIAL]
  google_results = [future.result() for future in google]
  official_results = [future.result() for future in official]
 fetch_wall = round(time.monotonic() - started, 2)
 metrics = {"fetch_wall_seconds": fetch_wall, "request_seconds_total": round(sum(r[2] for r in google_results + official_results), 2), "official_items": {}}
 for (category,query,language),(root,error,_) in zip(TOPICS,google_results):
  if error:errors.append(category+": "+error);continue
  for node in root.findall("./channel/item"):
   title=(node.findtext("title") or "").strip()
   link=(node.findtext("link") or "").strip()
   pub=parse_date(node.findtext("pubDate"))
   source_node=node.find("source")
   source=(source_node.text or "").strip() if source_node is not None else ""
   source_url=source_node.get("url","").strip() if source_node is not None else ""
   if source and news_host(source_url) not in ("","news.google.com"):
    if source_url.startswith("http://"):source_url="https://"+source_url[len("http://"):]
    publisher_urls.setdefault(source.casefold(),source_url)
   if not title or not link.startswith("https://") or not pub or not source:continue
   headline=title.removesuffix(" - "+source).strip()
   if not re.search(MARKET_TERMS[category],headline,re.IGNORECASE):continue
   if pub>NOW+dt.timedelta(minutes=10) or pub<NOW-dt.timedelta(days=7):continue
   # Google News fornece manchete, fonte e link; não fornece o texto integral verificado.
   normalized=re.sub(r"\W+","",title.lower())
   key=hashlib.sha256((normalized[:100]+"|"+source.lower()).encode()).hexdigest()[:18]
   hay=(title+" "+source).lower()
   regions=[name.title() for name,keys in COUNTRIES.items() if any(re.search(r"(?<!\w)"+re.escape(k)+r"(?!\w)",hay) for k in keys)]
   hits_high=[w for w in HIGH if w in hay];hits_med=[w for w in MED if w in hay]
   impact="Alto" if hits_high else "Médio" if hits_med else "Baixo"
   reason=("Termo de possível impacto elevado na manchete: "+", ".join(hits_high[:2]) if hits_high else
           "A manchete menciona fatores de mercado: "+", ".join(hits_med[:2]) if hits_med else
           "Monitoramento informativo; impacto econômico não confirmado")
   obj={"id":key,"title_original":title,"title_pt":None,"summary_pt":None,"summary_original":feed_summary(node,headline,source),
    "source":source,"url":link,"published_at":pub.isoformat(),"collected_at":NOW.isoformat(),
    "regions":regions or ["Global"],"category":category,"commodities":[category] if category in ("Óleo de palma","Soja","Petróleo") else [],
    "impact":impact,"impact_reason":reason,"context_confirmed":None,"commercial_analysis":None,
    "verification":"Metadados RSS; conteúdo integral não verificado","language":language,"source_type":"Google News RSS (agregador)"}
   if category=="Economia Brasileira":
    obj["regions"]=list(dict.fromkeys(["Brasil",*regions]))
   if key not in items or (category=="Conflitos Internacionais" and items[key]["category"]!="Economia Brasileira") or (items[key]["category"]!="Economia Brasileira" and (category=="Economia Brasileira" or pub>dt.datetime.fromisoformat(items[key]["published_at"]))):items[key]=obj
 for (source,_,category,region,language,kind),(articles,error,_) in zip(OFFICIAL,official_results):
  if error:
   errors.append(source+": "+error)
   continue
  count = 0
  for title,link,published,summary in articles:
   title = (title or "").strip()
   link = (link or "").strip()
   if not title or not link.startswith("https://") or not published or not NOW-dt.timedelta(days=7)<=published<=NOW+dt.timedelta(minutes=10):continue
   key = hashlib.sha256(("official|"+link).encode()).hexdigest()[:18]
   items[key] = {"id":key,"title_original":title,"title_pt":None,"summary_pt":None,"summary_original":summary,
    "source":source,"url":link,"published_at":published.astimezone(dt.timezone.utc).isoformat(),"collected_at":NOW.isoformat(),
    "regions":[region],"category":category,"commodities":[],"impact":"Médio",
    "impact_reason":"Publicação direta da instituição; relevância comercial depende do conteúdo.",
    "context_confirmed":None,"commercial_analysis":None,"verification":"Publicação da fonte oficial",
    "language":language,"source_type":"Fonte oficial direta"}
   count += 1
  metrics["official_items"][source] = count
 try:
  archive=json.loads(OUT.read_text(encoding="utf-8")).get("news",[])
 except (OSError,ValueError,TypeError):
  archive=[]
 cutoff=NOW-dt.timedelta(days=7)
 for article in archive:
  try: archived_at=dt.datetime.fromisoformat(article.get("published_at",""))
  except (ValueError,TypeError): continue
  if archived_at.tzinfo and cutoff<=archived_at<=NOW and article.get("id"):
   if article["id"] in items and items[article["id"]]["category"]=="Economia Brasileira" and items[article["id"]].get("source_type")!="Fonte oficial direta":
    items[article["id"]]=dict(article,category="Economia Brasileira",regions=list(dict.fromkeys(["Brasil",*article.get("regions",[])])))
   else:items.setdefault(article["id"],article)
 direct_articles=publisher_index()
 for key,article in list(items.items()):
  apply_news_link(article,publisher_urls,direct_articles)
  if not is_article_link(article):
   del items[key]
 existing_urls={article["url"].rstrip("/") for article in items.values()}
 for entry in [*curated_week(),*direct_feed_items(direct_articles)]:
  if not cutoff<=dt.datetime.fromisoformat(entry["published_at"])<=NOW:continue
  if entry["url"].rstrip("/") not in existing_urls:
   items[entry["id"]]=entry
   existing_urls.add(entry["url"].rstrip("/"))
 ranked=sorted(deduplicate_news(items.values()),key=lambda article:article["published_at"],reverse=True)
 reserved={}
 for source, *_ in OFFICIAL:
  for article in [n for n in ranked if n["source"]==source and n.get("source_type")=="Fonte oficial direta"][:4]:
   reserved[article["id"]]=article
 groups=[
  (sorted({topic[0] for topic in TOPICS}),lambda n:[n["category"]]),
  (["Global",*[name.title() for name in COUNTRIES]],lambda n:n["regions"]),
  (["Alto","Médio","Baixo"],lambda n:[n["impact"]]),
 ]
 for labels,values in groups:
  for label in labels:
   matching=[article for article in ranked if label in values(article)]
   for article in matching[:4]:
    reserved[article["id"]]=article
   if len(matching)<4:
    print("Cobertura em 7 dias:",label,len(matching),"de 4")
 for article in ranked:
  if len(reserved)>=200:break
  reserved.setdefault(article["id"],article)
 ordered=sorted(reserved.values(),key=lambda article:article["published_at"],reverse=True)
 if not ordered:
  raise RuntimeError("Nenhuma notícia com link direto disponível; mantendo a última publicação.")
 api_key=os.environ.get("PIXABAY_API_KEY", "").strip()
 image_dir=ROOT/"data"/"news-images"
 image_dir.mkdir(parents=True,exist_ok=True)
 base="./data/news-images/"
 legacy_bases=("https://antoniosilvagc9-design.github.io/Mundonovo-global-oils/data/news-images/","https://inteligencia-design.github.io/Mundonovo/data/news-images/")
 previous={}
 try:
  previous={n["id"]:n.get("image") for n in json.loads(OUT.read_text(encoding="utf-8"))["news"]}
 except (OSError,ValueError,KeyError,TypeError): pass
 identities=set(); digests=set(); used=set(); pools={}; attempts=0; count=0; stopped=False; failures=0
 economy_counts={}; economy_authors={}; theme_counts={}; aviation_authors=set()
 economy_total=sum(n["category"]=="Economia Brasileira" for n in ordered)
 visual_limit=max(2,(economy_total+5)//6)
 def economy_allowed(photo):
  v=economy_visual(photo); a=photo.get("author","")
  return economy_counts.get(v,0)<visual_limit and economy_authors.get(a,0)<max(2,(economy_total+9)//10)
 def economy_record(photo):
  v=economy_visual(photo); a=photo.get("author","")
  economy_counts[v]=economy_counts.get(v,0)+1; economy_authors[a]=economy_authors.get(a,0)+1
 # Preserve existing assignments before allocating new photographs.
 for item in ordered:
  item.pop("image",None)
  photo=previous.get(item["id"])
  if not isinstance(photo,dict) or not photo_relevant(photo,item): continue
  if item["category"]=="Aviação" and photo.get("author") in aviation_authors:continue
  # Retain valid unique photographs.
  identity=photo_identity(photo,item["category"])
  if not identity or identity in identities:continue
  url=photo.get("url","")
  for legacy in legacy_bases:
   if url.startswith(legacy):url=base+url.removeprefix(legacy);break
  filename=url.removeprefix(base)
  if url.startswith(base) and re.fullmatch(r"[a-f0-9]{24}\.jpg",filename) and not (image_dir/filename).is_file():
   item["image"]=dict(photo,url="https://inteligencia-design.github.io/Mundonovo/data/news-images/"+filename)
   identities.add(identity); count+=1
   if item["category"]=="Aviação":aviation_authors.add(photo.get("author"))
   if item["category"]=="Economia Brasileira":economy_record(photo)
   continue
  if url.startswith(base) and re.fullmatch(r"[a-f0-9]{24}\.jpg",filename) and filename not in used and (image_dir/filename).is_file():
   digest=hashlib.sha256((image_dir/filename).read_bytes()).digest()
   if digest in digests:continue
   digests.add(digest); identities.add(identity)
   item["image"]=dict(photo,url=url); used.add(filename); count+=1
   if item["category"]=="Aviação":aviation_authors.add(photo.get("author"))
   if item["category"]=="Economia Brasileira":economy_record(photo)
 priority={}; category_counts={}
 for item in sorted(ordered,key=lambda n:{"Alto":0,"Médio":1,"Baixo":2}.get(n.get("impact"),3)):
  category=item["category"]
  priority[item["id"]]=category_counts.get(category,0)
  category_counts[category]=priority[item["id"]]+1
 for item in sorted(ordered,key=lambda n:(priority[n["id"]],n["category"] not in ("Comércio exterior","Economia Brasileira","Logística"))):
  if "image" in item or stopped or not api_key: continue
  category=item["category"]
  country=COUNTRY_PHOTOS.get(item["id"])
  query=country[1] if country else category
  if category=="Economia Brasileira":
   theme=economy_theme(item); queries=ECONOMY_QUERIES[theme]; offset=theme_counts.get(theme,0)%len(queries); theme_counts[theme]=theme_counts.get(theme,0)+1
   queries=queries[offset:]+queries[:offset]
  elif category=="Conflitos Internacionais":
   headline=item.get("title_original","").lower()
   if re.search(r"ceasefire|peace|diploma|cessar|negocia|alto el fuego",headline):queries=["diplomatic meeting","international flags","conference room"]
   elif re.search(r"shipping|maritime|hormuz|red sea|mar[ií]tim|frete",headline):queries=["oil tanker sea","oil tanker port","world map"]
   elif re.search(r"sanction|san[cç]|sancion|embargo",headline):queries=["international flags","world map","government building"]
   else:queries=["world map diplomacy","international flags","city skyline","humanitarian aid"]
  else:queries=[query]
  regions=photo_regions(item)
  if regions:
   themes={"Economia Brasileira":{"fiscal":"government finance","rates":"central bank","prices":"supermarket","markets":"stock exchange","trade":"industry","currency":"currency","general":"economy"}[economy_theme(item)] if category=="Economia Brasileira" else "", "Óleo de palma":"oil palm plantation","Soja":"soybean field","Conflitos Internacionais":"diplomacy flags","Logística":"oil tanker","Petróleo":"oil refinery","Biodiesel":"biofuel","Câmbio":"currency","Comércio exterior":"trade"}
   queries=[PHOTO_QUERY[name]+" "+themes.get(category,"") for name in regions]
  if category=="Comércio exterior":
   theme=trade_photo_theme(item)[0]
   fallback={"semiconductor factory":["semiconductor","microchip","electronics","circuit board"],"grain export agriculture":["grain silo","wheat harvest","agriculture","grain"],"industrial factory":["factory","manufacturing","industrial production"],"international trade cargo port":["cargo port","customs","freight","shipping port"]}
   queries=[PHOTO_QUERY[name]+" "+theme for name in regions]+fallback.get(theme,[theme])
  if category=="Economia Brasileira":
   neutral={"fiscal":["government building","finance"],"rates":["central bank","interest rates","finance chart"],"prices":["supermarket","food market"],"markets":["stock market","financial chart"],"trade":["cargo port","factory"],"currency":["brazilian real","currency exchange"],"general":["finance","business meeting"]}
   queries+=ECONOMY_QUERIES[economy_theme(item)]+neutral[economy_theme(item)]
  if category=="Aviação":
   queries=aviation_theme(item)[0]
  if category=="Logística":
   queries+=["bulk carrier","grain terminal","cargo ship port","freight ship"]
  candidates=[]
  for query in dict.fromkeys(queries):
   if query not in pools:pools[query]=pixabay_images(query,api_key)
   candidates.extend(pools[query])
  if category=="Economia Brasileira":
   candidates.sort(key=lambda p:(economy_counts.get(economy_visual(p),0),economy_authors.get(p.get("author",""),0)))
  for photo in candidates:
   if not photo_relevant(photo,item):continue
   if category=="Aviação" and photo.get("author") in aviation_authors:continue
   # Prefer diversity through candidate sorting.
   if country:
    if not re.search(country[2],photo["page"]+" "+photo.get("tags",""),re.I):continue
    photo=dict(photo,illustrative_country=country[0])
   identity=photo_identity(photo,category)
   if not identity or identity in identities:continue
   filename=hashlib.sha256(identity.encode()).hexdigest()[:24]+".jpg"
   if filename in used: continue
   used.add(filename)
   target=image_dir/filename
   try:
    if not target.exists():
     if attempts>=len(ordered)+30: stopped=True; break
     attempts+=1
     req=urllib.request.Request(photo["url"],headers={"User-Agent":"Mozilla/5.0","Accept":"image/jpeg,image/*;q=0.9,*/*;q=0.1"})
     with urllib.request.urlopen(req,timeout=15) as response:
      content=response.read(5_000_001)
     if len(content)>5_000_000 or not content.startswith(b"\xff\xd8"):
      print("Imagem inválida ou acima do limite"); continue
     target.write_bytes(content)
    digest=hashlib.sha256(target.read_bytes()).digest()
    if digest in digests:continue
    identities.add(identity); digests.add(digest)
    item["image"]={"illustrative_country":photo.get("illustrative_country"),"tags":photo.get("tags",""),"url":base+filename,"page":photo["page"],"author":photo["author"]}
    if category=="Economia Brasileira":economy_record(photo)
    if category=="Aviação":aviation_authors.add(photo.get("author"))
    count+=1; failures=0; break
   except urllib.error.HTTPError as exc:
    print("Falha no download: HTTP",exc.code); failures+=1
    if exc.code in (403,429): stopped=True; break
    if failures>=5: failures=0; break
   except Exception as exc:
    print("Falha ao baixar imagem:",type(exc).__name__); failures+=1
    if failures>=5: failures=0; break
 print("Pixabay: downloads tentados",attempts,"notícias com imagens",count,"de",len(ordered))
 translate_titles(ordered)
 payload={"updated_at_utc":NOW.isoformat(),"feed":"Editores e fontes oficiais com links diretos; descoberta via Google News RSS","collection_metrics":metrics,"limitations":"Manchetes traduzidas automaticamente quando disponível; original preservado; resumo e análise não gerados sem acesso ao texto. Classificação heurística, não avaliação factual do impacto.","errors":errors,"news":ordered}
 OUT.parent.mkdir(exist_ok=True)
 print("Métricas da coleta:", json.dumps(metrics, ensure_ascii=False))
 OUT.write_text(json.dumps(payload,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
 print("Salvas",len(ordered),"notícias; fontes:",len(set(x["source"] for x in ordered)),"falhas:",len(errors))
if __name__=="__main__":main()
