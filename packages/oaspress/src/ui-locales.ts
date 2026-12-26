/**
 * 壳层界面词表的多语言扩展：在 zh / en 两套手写词表之外，为组件库
 * `@oas-ui/i18n` 支持的其余 15 个语种提供内置界面文案。
 *
 * 合成规则（每种语言两步）：
 *  1. 以本模块的文档专属字典为底稿（覆盖 `UiStrings` 全部键的完整翻译）；
 *  2. 与组件库语言包（`@oas-ui/i18n/<lang>`）做精确同名语义词条复用——
 *     `I18N_KEY_MAP` 列出的组件库 key 对应字段，取语言包消息值覆盖字典值
 *     （值须为非空字符串且不含 `{...}` 占位符才覆盖，否则保留字典值）。
 *     非重叠字段保留字典翻译，组件库未覆盖的语义（如 404 文案、搜索弹层
 *     空态词表）由文档字典补齐。
 *
 * 本模块只在 Node 构建 / SSR 侧经 `i18n.ts` 引用，不进浏览器客户端 bundle；
 * 静态 import 15 个语言数据包只增加构建期内存，不影响首屏客户端 JS。
 */

import type { UiStrings } from './types.js'

import arPack from '@oas-ui/i18n/ar'
import dePack from '@oas-ui/i18n/de'
import esPack from '@oas-ui/i18n/es'
import faPack from '@oas-ui/i18n/fa'
import frPack from '@oas-ui/i18n/fr'
import hePack from '@oas-ui/i18n/he'
import hiPack from '@oas-ui/i18n/hi'
import jaPack from '@oas-ui/i18n/ja'
import koPack from '@oas-ui/i18n/ko'
import ptPack from '@oas-ui/i18n/pt'
import ptBRPack from '@oas-ui/i18n/pt-BR'
import ruPack from '@oas-ui/i18n/ru'
import thPack from '@oas-ui/i18n/th'
import ukPack from '@oas-ui/i18n/uk'
import zhHantPack from '@oas-ui/i18n/zh-Hant'

/**
 * 组件库语言包 → `UiStrings` 字段的精确同名语义映射：
 * key 在 17 个语言包中全集一致（由组件库 completeness 测试保证）。
 * 不映射「上一步 / 下一步」类步骤语义（`steps.*` / `tour.*`）充分页词条，
 * 也不映射 `UiStrings` 未定义的字段（如代码复制成功态）。
 */
const I18N_KEY_MAP: ReadonlyArray<readonly [string, keyof UiStrings]> = [
  ['pagination.prev', 'pagerPrev'],
  ['pagination.next', 'pagerNext'],
  ['backTop.backToTop', 'backTop'],
  ['breadcrumb.nav', 'breadcrumbLabel'],
  ['code.copy', 'copy'],
  ['themeEditor.light', 'themeLight'],
  ['themeEditor.dark', 'themeDark'],
  ['searchBar.search', 'searchLabel'],
]

/** 繁体中文（zh-Hant）：文档专属字典（与组件库重叠字段随后被语言包值覆盖）。 */
const ZH_HANT_DICT: UiStrings = {
  tocHeading: '本頁目錄',
  pagerPrev: '上一頁',
  pagerNext: '下一頁',
  themeLabel: '主題模式',
  themeAuto: '跟隨系統',
  themeLight: '淺色',
  themeDark: '深色',
  versionRelease: '查看版本發布',
  headingAnchorLabel: '連結至本節',
  backTop: '回到頂部',
  notFoundTitle: '頁面不存在',
  notFoundText: '頁面不存在或已被移動。',
  backHome: '返回首頁',
  home: '首頁',
  breadcrumbLabel: '麵包屑',
  footerLinksLabel: '頁尾連結',
  skipToContent: '跳至主要內容',
  sidebarNavLabel: '網站導覽',
  pagerNavLabel: '上一頁 / 下一頁',
  copy: '複製',
  copyCodeLabel: '複製程式碼',
  langSwitchLabel: '切換語言',
  searchLabel: '搜尋',
  searchTooltip: '搜尋文件（Ctrl K）',
  searchPrompt: '輸入關鍵字，搜尋站內文件',
  searchNoResults: '找不到與「{query}」相關的內容',
  searchPreparing: '搜尋索引準備中，請稍候…',
  searchUnavailable: '搜尋僅在建置產物（oaspress build / preview）中可用',
  searchLoadFailed: '搜尋載入失敗，請稍後重試',
  otherGroup: '其他',
  taskCompletedLabel: '已完成',
  taskIncompleteLabel: '未完成',
  editLink: '編輯此頁',
  lastUpdated: '最後更新',
}

/** 日语。 */
const JA_DICT: UiStrings = {
  tocHeading: '目次',
  pagerPrev: '前のページ',
  pagerNext: '次のページ',
  themeLabel: 'テーマモード',
  themeAuto: 'システムに従う',
  themeLight: 'ライト',
  themeDark: 'ダーク',
  versionRelease: 'リリースを見る',
  headingAnchorLabel: 'このセクションへのリンク',
  backTop: 'トップへ戻る',
  notFoundTitle: 'ページが見つかりません',
  notFoundText: 'ページが存在しないか、移動されました。',
  backHome: 'ホームへ戻る',
  home: 'ホーム',
  breadcrumbLabel: 'パンくずリスト',
  footerLinksLabel: 'フッターリンク',
  skipToContent: '本文へスキップ',
  sidebarNavLabel: 'サイトナビゲーション',
  pagerNavLabel: '前 / 次',
  copy: 'コピー',
  copyCodeLabel: 'コードをコピー',
  langSwitchLabel: '言語を切り替える',
  searchLabel: '検索',
  searchTooltip: 'ドキュメントを検索（Ctrl K）',
  searchPrompt: 'キーワードを入力してドキュメントを検索',
  searchNoResults: '「{query}」に一致する結果はありません',
  searchPreparing: '検索インデックスを準備中です。しばらくお待ちください…',
  searchUnavailable: '検索はビルド済みサイト（oaspress build / preview）でのみ利用できます',
  searchLoadFailed: '検索の読み込みに失敗しました。しばらくしてからもう一度お試しください',
  otherGroup: 'その他',
  taskCompletedLabel: '完了',
  taskIncompleteLabel: '未完了',
  editLink: 'このページを編集',
  lastUpdated: '最終更新',
}

/** 韩语。 */
const KO_DICT: UiStrings = {
  tocHeading: '목차',
  pagerPrev: '이전 페이지',
  pagerNext: '다음 페이지',
  themeLabel: '테마 모드',
  themeAuto: '시스템 설정 따름',
  themeLight: '라이트',
  themeDark: '다크',
  versionRelease: '릴리스 보기',
  headingAnchorLabel: '이 섹션으로 연결',
  backTop: '맨 위로',
  notFoundTitle: '페이지를 찾을 수 없음',
  notFoundText: '페이지가 존재하지 않거나 이동되었습니다.',
  backHome: '홈으로 돌아가기',
  home: '홈',
  breadcrumbLabel: '이동 경로',
  footerLinksLabel: '푸터 링크',
  skipToContent: '본문으로 건너뛰기',
  sidebarNavLabel: '사이트 탐색',
  pagerNavLabel: '이전 / 다음',
  copy: '복사',
  copyCodeLabel: '코드 복사',
  langSwitchLabel: '언어 전환',
  searchLabel: '검색',
  searchTooltip: '문서 검색 (Ctrl K)',
  searchPrompt: '키워드를 입력하여 문서를 검색하세요',
  searchNoResults: '"{query}"에 대한 결과가 없습니다',
  searchPreparing: '검색 인덱스를 준비하고 있습니다. 잠시만 기다려 주세요…',
  searchUnavailable: '검색은 빌드된 사이트(oaspress build / preview)에서만 사용할 수 있습니다',
  searchLoadFailed: '검색을 불러오지 못했습니다. 나중에 다시 시도해 주세요',
  otherGroup: '기타',
  taskCompletedLabel: '완료됨',
  taskIncompleteLabel: '완료되지 않음',
  editLink: '이 페이지 편집',
  lastUpdated: '마지막 업데이트',
}

/** 德语。 */
const DE_DICT: UiStrings = {
  tocHeading: 'Auf dieser Seite',
  pagerPrev: 'Zurück',
  pagerNext: 'Weiter',
  themeLabel: 'Farbschema',
  themeAuto: 'System',
  themeLight: 'Hell',
  themeDark: 'Dunkel',
  versionRelease: 'Veröffentlichungen ansehen',
  headingAnchorLabel: 'Link zu diesem Abschnitt',
  backTop: 'Nach oben',
  notFoundTitle: 'Seite nicht gefunden',
  notFoundText: 'Seite nicht gefunden oder verschoben.',
  backHome: 'Zur Startseite',
  home: 'Startseite',
  breadcrumbLabel: 'Breadcrumb',
  footerLinksLabel: 'Footer-Links',
  skipToContent: 'Zum Inhalt springen',
  sidebarNavLabel: 'Website-Navigation',
  pagerNavLabel: 'Zurück / Weiter',
  copy: 'Kopieren',
  copyCodeLabel: 'Code kopieren',
  langSwitchLabel: 'Sprache wechseln',
  searchLabel: 'Suchen',
  searchTooltip: 'Dokumentation durchsuchen (Strg K)',
  searchPrompt: 'Begriffe eingeben, um die Dokumentation zu durchsuchen',
  searchNoResults: 'Keine Ergebnisse für „{query}“',
  searchPreparing: 'Suchindex wird vorbereitet, bitte warten…',
  searchUnavailable: 'Die Suche ist nur in der gebauten Website verfügbar (oaspress build / preview)',
  searchLoadFailed: 'Suche konnte nicht geladen werden, bitte später erneut versuchen',
  otherGroup: 'Sonstiges',
  taskCompletedLabel: 'Erledigt',
  taskIncompleteLabel: 'Nicht erledigt',
  editLink: 'Diese Seite bearbeiten',
  lastUpdated: 'Zuletzt aktualisiert',
}

/** 法语。 */
const FR_DICT: UiStrings = {
  tocHeading: 'Sommaire',
  pagerPrev: 'Précédent',
  pagerNext: 'Suivant',
  themeLabel: 'Thème',
  themeAuto: 'Système',
  themeLight: 'Clair',
  themeDark: 'Sombre',
  versionRelease: 'Voir les versions',
  headingAnchorLabel: 'Lien vers cette section',
  backTop: 'Haut de page',
  notFoundTitle: 'Page introuvable',
  notFoundText: 'Page introuvable ou déplacée.',
  backHome: 'Retour à l’accueil',
  home: 'Accueil',
  breadcrumbLabel: 'Fil d’Ariane',
  footerLinksLabel: 'Liens de pied de page',
  skipToContent: 'Aller au contenu',
  sidebarNavLabel: 'Navigation du site',
  pagerNavLabel: 'Précédent / Suivant',
  copy: 'Copier',
  copyCodeLabel: 'Copier le code',
  langSwitchLabel: 'Changer de langue',
  searchLabel: 'Rechercher',
  searchTooltip: 'Rechercher dans la documentation (Ctrl K)',
  searchPrompt: 'Saisissez des mots-clés pour rechercher dans la documentation',
  searchNoResults: 'Aucun résultat pour « {query} »',
  searchPreparing: 'Préparation de l’index de recherche, veuillez patienter…',
  searchUnavailable: 'La recherche n’est disponible que sur le site construit (oaspress build / preview)',
  searchLoadFailed: 'Échec du chargement de la recherche, veuillez réessayer plus tard',
  otherGroup: 'Autres',
  taskCompletedLabel: 'Terminé',
  taskIncompleteLabel: 'Non terminé',
  editLink: 'Modifier cette page',
  lastUpdated: 'Dernière mise à jour',
}

/** 西班牙语。 */
const ES_DICT: UiStrings = {
  tocHeading: 'En esta página',
  pagerPrev: 'Anterior',
  pagerNext: 'Siguiente',
  themeLabel: 'Tema',
  themeAuto: 'Sistema',
  themeLight: 'Claro',
  themeDark: 'Oscuro',
  versionRelease: 'Ver versiones',
  headingAnchorLabel: 'Enlace a esta sección',
  backTop: 'Volver arriba',
  notFoundTitle: 'Página no encontrada',
  notFoundText: 'La página no existe o ha sido movida.',
  backHome: 'Volver al inicio',
  home: 'Inicio',
  breadcrumbLabel: 'Ruta de navegación',
  footerLinksLabel: 'Enlaces del pie de página',
  skipToContent: 'Ir al contenido',
  sidebarNavLabel: 'Navegación del sitio',
  pagerNavLabel: 'Anterior / Siguiente',
  copy: 'Copiar',
  copyCodeLabel: 'Copiar código',
  langSwitchLabel: 'Cambiar idioma',
  searchLabel: 'Buscar',
  searchTooltip: 'Buscar en la documentación (Ctrl K)',
  searchPrompt: 'Escribe palabras clave para buscar en la documentación',
  searchNoResults: 'Sin resultados para «{query}»',
  searchPreparing: 'Preparando el índice de búsqueda, espera un momento…',
  searchUnavailable: 'La búsqueda solo está disponible en el sitio construido (oaspress build / preview)',
  searchLoadFailed: 'No se pudo cargar la búsqueda, inténtalo de nuevo más tarde',
  otherGroup: 'Otros',
  taskCompletedLabel: 'Completado',
  taskIncompleteLabel: 'Sin completar',
  editLink: 'Editar esta página',
  lastUpdated: 'Última actualización',
}

/** 葡萄牙语（欧洲）。 */
const PT_DICT: UiStrings = {
  tocHeading: 'Nesta página',
  pagerPrev: 'Anterior',
  pagerNext: 'Seguinte',
  themeLabel: 'Tema',
  themeAuto: 'Sistema',
  themeLight: 'Claro',
  themeDark: 'Escuro',
  versionRelease: 'Ver versões',
  headingAnchorLabel: 'Ligar a esta secção',
  backTop: 'Voltar ao topo',
  notFoundTitle: 'Página não encontrada',
  notFoundText: 'Página não encontrada ou foi movida.',
  backHome: 'Voltar à página inicial',
  home: 'Início',
  breadcrumbLabel: 'Caminho de navegação',
  footerLinksLabel: 'Ligações do rodapé',
  skipToContent: 'Saltar para o conteúdo',
  sidebarNavLabel: 'Navegação do site',
  pagerNavLabel: 'Anterior / Seguinte',
  copy: 'Copiar',
  copyCodeLabel: 'Copiar código',
  langSwitchLabel: 'Mudar idioma',
  searchLabel: 'Pesquisar',
  searchTooltip: 'Pesquisar na documentação (Ctrl K)',
  searchPrompt: 'Escreva palavras-chave para pesquisar na documentação',
  searchNoResults: 'Sem resultados para «{query}»',
  searchPreparing: 'A preparar o índice de pesquisa, aguarde…',
  searchUnavailable: 'A pesquisa só está disponível no site construído (oaspress build / preview)',
  searchLoadFailed: 'Falha ao carregar a pesquisa, tente novamente mais tarde',
  otherGroup: 'Outros',
  taskCompletedLabel: 'Concluído',
  taskIncompleteLabel: 'Não concluído',
  editLink: 'Editar esta página',
  lastUpdated: 'Última atualização',
}

/** 葡萄牙语（巴西）。 */
const PT_BR_DICT: UiStrings = {
  tocHeading: 'Nesta página',
  pagerPrev: 'Anterior',
  pagerNext: 'Próxima',
  themeLabel: 'Tema',
  themeAuto: 'Sistema',
  themeLight: 'Claro',
  themeDark: 'Escuro',
  versionRelease: 'Ver versões',
  headingAnchorLabel: 'Link para esta seção',
  backTop: 'Voltar ao topo',
  notFoundTitle: 'Página não encontrada',
  notFoundText: 'Página não encontrada ou foi movida.',
  backHome: 'Voltar para a página inicial',
  home: 'Início',
  breadcrumbLabel: 'Trilha de navegação',
  footerLinksLabel: 'Links do rodapé',
  skipToContent: 'Pular para o conteúdo',
  sidebarNavLabel: 'Navegação do site',
  pagerNavLabel: 'Anterior / Próxima',
  copy: 'Copiar',
  copyCodeLabel: 'Copiar código',
  langSwitchLabel: 'Mudar idioma',
  searchLabel: 'Pesquisar',
  searchTooltip: 'Pesquisar na documentação (Ctrl K)',
  searchPrompt: 'Digite palavras-chave para pesquisar na documentação',
  searchNoResults: 'Nenhum resultado para "{query}"',
  searchPreparing: 'Preparando o índice de pesquisa, aguarde…',
  searchUnavailable: 'A pesquisa só está disponível no site construído (oaspress build / preview)',
  searchLoadFailed: 'Falha ao carregar a pesquisa, tente novamente mais tarde',
  otherGroup: 'Outros',
  taskCompletedLabel: 'Concluído',
  taskIncompleteLabel: 'Não concluído',
  editLink: 'Editar esta página',
  lastUpdated: 'Última atualização',
}

/** 俄语。 */
const RU_DICT: UiStrings = {
  tocHeading: 'На этой странице',
  pagerPrev: 'Назад',
  pagerNext: 'Вперёд',
  themeLabel: 'Тема',
  themeAuto: 'Системная',
  themeLight: 'Светлая',
  themeDark: 'Тёмная',
  versionRelease: 'Смотреть релизы',
  headingAnchorLabel: 'Ссылка на этот раздел',
  backTop: 'Наверх',
  notFoundTitle: 'Страница не найдена',
  notFoundText: 'Страница не существует или была перемещена.',
  backHome: 'На главную',
  home: 'Главная',
  breadcrumbLabel: 'Навигационная цепочка',
  footerLinksLabel: 'Ссылки в подвале',
  skipToContent: 'Перейти к содержимому',
  sidebarNavLabel: 'Навигация по сайту',
  pagerNavLabel: 'Назад / Вперёд',
  copy: 'Копировать',
  copyCodeLabel: 'Копировать код',
  langSwitchLabel: 'Сменить язык',
  searchLabel: 'Поиск',
  searchTooltip: 'Поиск по документации (Ctrl K)',
  searchPrompt: 'Введите ключевые слова для поиска по документации',
  searchNoResults: 'Нет результатов по запросу «{query}»',
  searchPreparing: 'Индекс поиска готовится, подождите немного…',
  searchUnavailable: 'Поиск доступен только в собранном сайте (oaspress build / preview)',
  searchLoadFailed: 'Не удалось загрузить поиск, попробуйте позже',
  otherGroup: 'Прочее',
  taskCompletedLabel: 'Выполнено',
  taskIncompleteLabel: 'Не выполнено',
  editLink: 'Редактировать эту страницу',
  lastUpdated: 'Последнее обновление',
}

/** 阿拉伯语（RTL；与示例站 `ar.ui` 覆写同源译法，覆写语义保持一致）。 */
const AR_DICT: UiStrings = {
  tocHeading: 'محتويات الصفحة',
  pagerPrev: 'السابق',
  pagerNext: 'التالي',
  themeLabel: 'نمط السمة',
  themeAuto: 'حسب النظام',
  themeLight: 'فاتح',
  themeDark: 'داكن',
  versionRelease: 'عرض الإصدارات',
  headingAnchorLabel: 'الرابط إلى هذا القسم',
  backTop: 'العودة إلى الأعلى',
  notFoundTitle: 'الصفحة غير موجودة',
  notFoundText: 'الصفحة غير موجودة أو تم نقلها.',
  backHome: 'العودة إلى الرئيسية',
  home: 'الرئيسية',
  breadcrumbLabel: 'مسار التنقل',
  footerLinksLabel: 'روابط التذييل',
  skipToContent: 'الانتقال إلى المحتوى',
  sidebarNavLabel: 'تنقّل الموقع',
  pagerNavLabel: 'السابق / التالي',
  copy: 'نسخ',
  copyCodeLabel: 'نسخ الشيفرة',
  langSwitchLabel: 'تبديل اللغة',
  searchLabel: 'بحث',
  searchTooltip: 'بحث في المستندات (Ctrl K)',
  searchPrompt: 'اكتب كلمات للبحث في مستندات الموقع',
  searchNoResults: 'لا توجد نتائج لـ «{query}»',
  searchPreparing: 'جارٍ تحضير فهرس البحث، حاول بعد قليل…',
  searchUnavailable: 'البحث متاح فقط في النسخة المبنية (oaspress build / preview)',
  searchLoadFailed: 'تعذّر تحميل البحث، حاول مرة أخرى لاحقًا',
  otherGroup: 'أخرى',
  taskCompletedLabel: 'مكتمل',
  taskIncompleteLabel: 'غير مكتمل',
  editLink: 'تعديل هذه الصفحة',
  lastUpdated: 'آخر تحديث',
}

/** 印地语。 */
const HI_DICT: UiStrings = {
  tocHeading: 'इस पृष्ठ पर',
  pagerPrev: 'पिछला',
  pagerNext: 'अगला',
  themeLabel: 'थीम मोड',
  themeAuto: 'सिस्टम के अनुसार',
  themeLight: 'लाइट',
  themeDark: 'डार्क',
  versionRelease: 'रिलीज़ देखें',
  headingAnchorLabel: 'इस अनुभाग का लिंक',
  backTop: 'ऊपर जाएँ',
  notFoundTitle: 'पृष्ठ नहीं मिला',
  notFoundText: 'पृष्ठ मौजूद नहीं है या स्थानांतरित हो गया है।',
  backHome: 'होम पर जाएँ',
  home: 'होम',
  breadcrumbLabel: 'ब्रेडक्रंब',
  footerLinksLabel: 'फ़ुटर लिंक',
  skipToContent: 'सामग्री पर जाएँ',
  sidebarNavLabel: 'साइट नेविगेशन',
  pagerNavLabel: 'पिछला / अगला',
  copy: 'कॉपी करें',
  copyCodeLabel: 'कोड कॉपी करें',
  langSwitchLabel: 'भाषा बदलें',
  searchLabel: 'खोजें',
  searchTooltip: 'दस्तावेज़ खोजें (Ctrl K)',
  searchPrompt: 'दस्तावेज़ खोजने के लिए कीवर्ड लिखें',
  searchNoResults: '“{query}” के लिए कोई परिणाम नहीं मिला',
  searchPreparing: 'खोज अनुक्रमणिका तैयार हो रही है, कृपया प्रतीक्षा करें…',
  searchUnavailable: 'खोज केवल बनाई गई साइट (oaspress build / preview) में उपलब्ध है',
  searchLoadFailed: 'खोज लोड करने में विफल, कृपया बाद में पुनः प्रयास करें',
  otherGroup: 'अन्य',
  taskCompletedLabel: 'पूर्ण हुआ',
  taskIncompleteLabel: 'अपूर्ण',
  editLink: 'इस पृष्ठ को संपादित करें',
  lastUpdated: 'अंतिम अपडेट',
}

/** 泰语。 */
const TH_DICT: UiStrings = {
  tocHeading: 'ในหน้านี้',
  pagerPrev: 'ก่อนหน้า',
  pagerNext: 'ถัดไป',
  themeLabel: 'โหมดธีม',
  themeAuto: 'ตามระบบ',
  themeLight: 'สว่าง',
  themeDark: 'มืด',
  versionRelease: 'ดูรุ่นที่เผยแพร่',
  headingAnchorLabel: 'ลิงก์ไปยังส่วนนี้',
  backTop: 'กลับขึ้นด้านบน',
  notFoundTitle: 'ไม่พบหน้านี้',
  notFoundText: 'ไม่พบหน้านี้ หรือหน้านี้ถูกย้ายแล้ว',
  backHome: 'กลับหน้าแรก',
  home: 'หน้าแรก',
  breadcrumbLabel: 'เส้นทางการนำทาง',
  footerLinksLabel: 'ลิงก์ส่วนท้าย',
  skipToContent: 'ข้ามไปที่เนื้อหา',
  sidebarNavLabel: 'การนำทางของไซต์',
  pagerNavLabel: 'ก่อนหน้า / ถัดไป',
  copy: 'คัดลอก',
  copyCodeLabel: 'คัดลอกโค้ด',
  langSwitchLabel: 'เปลี่ยนภาษา',
  searchLabel: 'ค้นหา',
  searchTooltip: 'ค้นหาเอกสาร (Ctrl K)',
  searchPrompt: 'พิมพ์คำสำคัญเพื่อค้นหาเอกสารในไซต์',
  searchNoResults: 'ไม่พบผลลัพธ์สำหรับ “{query}”',
  searchPreparing: 'กำลังเตรียมดัชนีการค้นหา โปรดรอสักครู่…',
  searchUnavailable: 'การค้นหาใช้ได้เฉพาะในไซต์ที่ build แล้ว (oaspress build / preview)',
  searchLoadFailed: 'โหลดการค้นหาไม่สำเร็จ โปรดลองอีกครั้งภายหลัง',
  otherGroup: 'อื่น ๆ',
  taskCompletedLabel: 'เสร็จสิ้น',
  taskIncompleteLabel: 'ยังไม่เสร็จสิ้น',
  editLink: 'แก้ไขหน้านี้',
  lastUpdated: 'อัปเดตล่าสุด',
}

/** 乌克兰语。 */
const UK_DICT: UiStrings = {
  tocHeading: 'На цій сторінці',
  pagerPrev: 'Назад',
  pagerNext: 'Вперед',
  themeLabel: 'Тема',
  themeAuto: 'Системна',
  themeLight: 'Світла',
  themeDark: 'Темна',
  versionRelease: 'Переглянути релізи',
  headingAnchorLabel: 'Посилання на цей розділ',
  backTop: 'Догори',
  notFoundTitle: 'Сторінку не знайдено',
  notFoundText: 'Сторінка не існує або була переміщена.',
  backHome: 'На головну',
  home: 'Головна',
  breadcrumbLabel: 'Навігаційний ланцюжок',
  footerLinksLabel: 'Посилання у футері',
  skipToContent: 'Перейти до вмісту',
  sidebarNavLabel: 'Навігація сайту',
  pagerNavLabel: 'Назад / Вперед',
  copy: 'Копіювати',
  copyCodeLabel: 'Копіювати код',
  langSwitchLabel: 'Змінити мову',
  searchLabel: 'Пошук',
  searchTooltip: 'Пошук у документації (Ctrl K)',
  searchPrompt: 'Введіть ключові слова для пошуку в документації',
  searchNoResults: 'Немає результатів за запитом «{query}»',
  searchPreparing: 'Індекс пошуку готується, зачекайте…',
  searchUnavailable: 'Пошук доступний лише в зібраному сайті (oaspress build / preview)',
  searchLoadFailed: 'Не вдалося завантажити пошук, спробуйте пізніше',
  otherGroup: 'Інше',
  taskCompletedLabel: 'Виконано',
  taskIncompleteLabel: 'Не виконано',
  editLink: 'Редагувати цю сторінку',
  lastUpdated: 'Останнє оновлення',
}

/** 希伯来语（RTL）。 */
const HE_DICT: UiStrings = {
  tocHeading: 'בעמוד הזה',
  pagerPrev: 'הקודם',
  pagerNext: 'הבא',
  themeLabel: 'ערכת נושא',
  themeAuto: 'לפי המערכת',
  themeLight: 'בהיר',
  themeDark: 'כהה',
  versionRelease: 'הצגת גרסאות',
  headingAnchorLabel: 'קישור למקטע זה',
  backTop: 'חזרה למעלה',
  notFoundTitle: 'העמוד לא נמצא',
  notFoundText: 'העמוד לא קיים או הועבר.',
  backHome: 'חזרה לדף הבית',
  home: 'דף הבית',
  breadcrumbLabel: 'נתיב ניווט',
  footerLinksLabel: 'קישורי תחתית',
  skipToContent: 'מעבר לתוכן',
  sidebarNavLabel: 'ניווט באתר',
  pagerNavLabel: 'הקודם / הבא',
  copy: 'העתקה',
  copyCodeLabel: 'העתקת קוד',
  langSwitchLabel: 'החלפת שפה',
  searchLabel: 'חיפוש',
  searchTooltip: 'חיפוש בתיעוד (Ctrl K)',
  searchPrompt: 'הקלידו מילות מפתח לחיפוש בתיעוד',
  searchNoResults: 'אין תוצאות עבור “{query}”',
  searchPreparing: 'מדד החיפוש בהכנה, המתינו רגע…',
  searchUnavailable: 'החיפוש זמין רק באתר הבנוי (oaspress build / preview)',
  searchLoadFailed: 'טעינת החיפוש נכשלה, נסו שוב מאוחר יותר',
  otherGroup: 'אחר',
  taskCompletedLabel: 'הושלם',
  taskIncompleteLabel: 'לא הושלם',
  editLink: 'עריכת העמוד הזה',
  lastUpdated: 'עודכן לאחרונה',
}

/** 波斯语（RTL）。 */
const FA_DICT: UiStrings = {
  tocHeading: 'در این صفحه',
  pagerPrev: 'قبلی',
  pagerNext: 'بعدی',
  themeLabel: 'حالت پوسته',
  themeAuto: 'بر اساس سیستم',
  themeLight: 'روشن',
  themeDark: 'تاریک',
  versionRelease: 'مشاهده نسخه‌ها',
  headingAnchorLabel: 'پیوند به این بخش',
  backTop: 'بازگشت به بالا',
  notFoundTitle: 'صفحه پیدا نشد',
  notFoundText: 'صفحه وجود ندارد یا جابه‌جا شده است.',
  backHome: 'بازگشت به خانه',
  home: 'خانه',
  breadcrumbLabel: 'مسیر راهنما',
  footerLinksLabel: 'پیوندهای پانوشت',
  skipToContent: 'پرش به محتوا',
  sidebarNavLabel: 'ناوبری سایت',
  pagerNavLabel: 'قبلی / بعدی',
  copy: 'کپی',
  copyCodeLabel: 'کپی کد',
  langSwitchLabel: 'تغییر زبان',
  searchLabel: 'جستجو',
  searchTooltip: 'جستجو در مستندات (Ctrl K)',
  searchPrompt: 'برای جستجو در مستندات کلیدواژه بنویسید',
  searchNoResults: 'نتیجه‌ای برای «{query}» یافت نشد',
  searchPreparing: 'در حال آماده‌سازی نمایه جستجو، اندکی صبر کنید…',
  searchUnavailable: 'جستجو فقط در نسخه ساخته‌شده (oaspress build / preview) در دسترس است',
  searchLoadFailed: 'بارگیری جستجو ناموفق بود، بعداً دوباره تلاش کنید',
  otherGroup: 'سایر',
  taskCompletedLabel: 'انجام شد',
  taskIncompleteLabel: 'انجام نشده',
  editLink: 'ویرایش این صفحه',
  lastUpdated: 'آخرین به‌روزرسانی',
}

/**
 * 以字典为底稿合成单语词表：`I18N_KEY_MAP` 命中的组件库消息值（非空字符串
 * 且不含 `{` 占位符）覆盖对应字段，其余字段保留字典翻译。
 */
function mergeLocalePack(dict: UiStrings, messages: Record<string, string | undefined>): UiStrings {
  const merged: UiStrings = { ...dict }
  for (const [key, field] of I18N_KEY_MAP) {
    const value = messages[key]
    if (typeof value === 'string' && value !== '' && !value.includes('{')) {
      merged[field] = value
    }
  }
  return merged
}

const zhHantStrings = mergeLocalePack(ZH_HANT_DICT, zhHantPack.messages)
const jaStrings = mergeLocalePack(JA_DICT, jaPack.messages)
const koStrings = mergeLocalePack(KO_DICT, koPack.messages)
const deStrings = mergeLocalePack(DE_DICT, dePack.messages)
const frStrings = mergeLocalePack(FR_DICT, frPack.messages)
const esStrings = mergeLocalePack(ES_DICT, esPack.messages)
const ptStrings = mergeLocalePack(PT_DICT, ptPack.messages)
const ptBRStrings = mergeLocalePack(PT_BR_DICT, ptBRPack.messages)
const ruStrings = mergeLocalePack(RU_DICT, ruPack.messages)
const arStrings = mergeLocalePack(AR_DICT, arPack.messages)
const hiStrings = mergeLocalePack(HI_DICT, hiPack.messages)
const thStrings = mergeLocalePack(TH_DICT, thPack.messages)
const ukStrings = mergeLocalePack(UK_DICT, ukPack.messages)
const heStrings = mergeLocalePack(HE_DICT, hePack.messages)
const faStrings = mergeLocalePack(FA_DICT, faPack.messages)

/**
 * 15 个新增语种的内置词表（键为语言代码；`zh-Hant` 附 `zh-TW` / `zh-HK`
 * 习惯别名，指向同一繁体词表）。由 `i18n.ts` 并入手表供 `uiStrings` 查找。
 */
export const EXTRA_STRING_SETS: Record<string, UiStrings> = {
  'zh-Hant': zhHantStrings,
  'zh-TW': zhHantStrings,
  'zh-HK': zhHantStrings,
  ja: jaStrings,
  ko: koStrings,
  de: deStrings,
  fr: frStrings,
  es: esStrings,
  pt: ptStrings,
  'pt-BR': ptBRStrings,
  ru: ruStrings,
  ar: arStrings,
  hi: hiStrings,
  th: thStrings,
  uk: ukStrings,
  he: heStrings,
  fa: faStrings,
}
