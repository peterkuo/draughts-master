'use strict';

// Classic International Draughts 10x10 Openings, Combinations (Shots), and Endgames.
// Every study uses FMJD 1..50 PDN notation or FMJD FEN verified by DraughtsEngine.
const DraughtsClassics = (() => {
  const CATEGORIES = [
    { id: 'all', key: 'studyCatAll' },
    { id: 'opening', key: 'studyCatOpening' },
    { id: 'tactic', key: 'studyCatTactic' },
    { id: 'endgame', key: 'studyCatEndgame' }
  ];

  const GAMES = [
    {
      id: 'opening-32-28-classic',
      cat: 'opening',
      title: {
        en: 'Classical 32-28 Center Opening',
        'zh-TW': '古典 32-28 中央爭奪開局',
        'zh-CN': '古典 32-28 中央争夺开局',
        ja: '古典 32-28 中央定跡'
      },
      note: {
        en: 'The most popular FMJD grandmaster opening: White claims the center with 32-28 and builds a harmonious classical formation.',
        'zh-TW': 'FMJD 世界賽最經典的 32-28 起手，雙方圍繞 27/28/23/24 中央要衝展開陣地爭奪。',
        'zh-CN': 'FMJD 世界赛最经典的 32-28 起手，双方围绕 27/28/23/24 中央要冲展开阵地争夺。'
      },
      moves: ['32-28', '18-23', '33-29', '23x32', '37x28', '20-25', '38-33', '17-22', '28x17', '11x22', '31-27', '22x31', '36x27', '19-23']
    },
    {
      id: 'opening-34-29-roozenburg',
      cat: 'opening',
      title: {
        en: 'Roozenburg Attack Formation (34-29)',
        'zh-TW': '羅森堡進攻體系（34-29）',
        'zh-CN': '罗森堡进攻体系（34-29）',
        ja: 'ローゼンブルグ攻撃（34-29）'
      },
      note: {
        en: 'Named after World Champion Piet Roozenburg: White establishes a sharp wedge on 27 and 29.',
        'zh-TW': '以世界冠軍 Piet Roozenburg 命名的銳利佈局，白方以 27 與 29 雙楔壓迫黑方中路。',
        'zh-CN': '以世界冠军 Piet Roozenburg 命名的锐利布局，白方以 27 与 29 双楔压迫黑方中路。'
      },
      moves: ['34-29', '19-23', '40-34', '14-19', '32-28', '23x32', '37x28', '17-21', '45-40', '20-24', '29x20', '15x24', '34-29', '10-14']
    },
    {
      id: 'tactic-coup-royal-shot',
      cat: 'tactic',
      title: {
        en: 'Combination: 1-for-3 Majority Capture Sweep',
        'zh-TW': '組合戰術：棄一吃三貫穿升王',
        'zh-CN': '组合战术：弃一吃三贯穿升王',
        ja: '手筋：1枚捨てて3枚抜き昇格'
      },
      note: {
        en: 'White sacrifices a single man with 29-23!, forcing Black 19x28 and unleashing a 3-piece sweep 33x2 straight to the King rank!',
        'zh-TW': '白方以 29-23! 誘吃棄子，迫使黑方 19x28 後發動 33x2 三連跳直衝底線升王！',
        'zh-CN': '白方以 29-23! 诱吃弃子，迫使黑方 19x28 后发动 33x2 三连跳直冲底线升王！'
      },
      fen: 'W:W29,33,39,45:B19,17,7,16',
      moves: ['29-23', '19x28', '33x2']
    },
    {
      id: 'tactic-flying-king-diagonal',
      cat: 'tactic',
      title: {
        en: 'Flying King: Long-Diagonal Double Sweep',
        'zh-TW': '飛王戰術：長對角線雙吃絕殺',
        'zh-CN': '飞王战术：长对角线双吃绝杀',
        ja: 'フライングキング長距離二枚抜き'
      },
      note: {
        en: 'Demonstrates the awesome reach of a 10x10 Flying King sweeping across opposite corners in a single turn.',
        'zh-TW': '示範 10×10 國際跳棋飛王的長距離統治力：一回合橫跨長對角線連吃並封死對手。',
        'zh-CN': '示范 10×10 国际跳棋飞王的长距离统治力：一回合横跨长对角线连吃并封死对手。'
      },
      fen: 'W:WK46,45:B32,13,17',
      moves: ['46x21']
    },
    {
      id: 'tactic-backward-capture-trap',
      cat: 'tactic',
      title: {
        en: 'Backward Capture Trap (FMJD Specialty)',
        'zh-TW': '後向吃子陷阱（10×10 獨有戰術）',
        'zh-CN': '后向吃子陷阱（10×10 独有战术）',
        ja: '後方取りの罠（10×10特有）'
      },
      note: {
        en: 'Unlike 8x8 American Checkers, ordinary men capture backward too! Sacrifice 34-29 so Black 23x34 walks into the forward+backward double jump 40x38!',
        'zh-TW': '不同於 8×8 西洋跳棋，國際跳棋普通兵也可向後吃子！棄子 34-29 誘吃 23x34 後，40x38 前跳再後跳一舉雙吃！',
        'zh-CN': '不同于 8×8 西洋跳棋，国际跳棋普通兵也可向后吃子！弃子 34-29 诱吃 23x34 后，40x38 前跳再后跳一举双吃！'
      },
      fen: 'W:W34,40,45:B23,33,12',
      moves: ['34-29', '23x34', '40x38']
    },
    {
      id: 'endgame-three-kings-net',
      cat: 'endgame',
      title: {
        en: 'Endgame: 3 Kings vs 1 King Main-Diagonal Trap',
        'zh-TW': '殘局：三王對單王主對角線圍捕',
        'zh-CN': '残局：三王对单王主对角线围捕',
        ja: '終盤：3キング対1キングの大対角線包囲'
      },
      note: {
        en: 'Three Flying Kings control the main diagonal (5–46) and force the lone enemy King into a fatal sacrifice.',
        'zh-TW': '三枚飛王聯手掌控 5–46 主對角線，壓縮單王空間完成必殺圍捕。',
        'zh-CN': '三枚飞王联手掌控 5–46 主对角线，压缩单王空间完成必杀围捕。'
      },
      fen: 'W:WK5,K27,K46:BK17',
      moves: ['27-22', '17x28', '46x23']
    }
  ];

  function getTitle(g, lang) {
    return (g.title && (g.title[lang] || g.title.en)) || g.id;
  }

  function getNote(g, lang) {
    return (g.note && (g.note[lang] || g.note.en)) || '';
  }

  return { CATEGORIES, GAMES, getTitle, getNote };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = DraughtsClassics;
}
