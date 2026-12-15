import type { Effects } from '../shared/gameTypes';

/**
 * 可交互建筑与地点行动。
 *
 * 周计划卡仍是主循环；这里的 `plan` 行动只负责回答“这张卡在哪做、能不能做、
 * 一周能做几次、效率多少”，不会另开一套行动次数。`instant` 行动是文档里
 * 本来就以“去某个建筑做一次”为单位的互动。
 */
export type BuildingActionKind = 'plan' | 'instant' | 'link' | 'unsupported';

export interface BuildingActionDef {
  id: string;
  name: string;
  desc: string;
  kind: BuildingActionKind;
  /** 可承接的周计划卡。 */
  planIds?: string[];
  /** 学习效率倍率；只放大正数学业值。 */
  efficiency?: number;
  /** 上课效率随压力在 85%–100% 之间浮动。 */
  pressureEfficiency?: boolean;
  /** 每周次数；0 或缺省表示不限。 */
  weeklyLimit?: number;
  /** 到某个周数后改用另一个次数上限（0 表示不限）。 */
  limitSwitchWeek?: number;
  weeklyLimitAfterSwitch?: number;
  /** 结伴人数范围与每人额外效率。 */
  companions?: { min: number; max: number; bonus?: number; maxBonus?: number };
  requiresItem?: string;
  consumeItem?: string;
  requiresFlag?: string;
  requiresNoFlag?: string;
  /** 行动对象要求；对象由玩家在建筑卡里选择。 */
  target?: 'femaleFriend' | 'maleFriend' | 'friend';
  minPressure?: number;
  maxPressure?: number;
  minFame?: number;
  maxFame?: number;
  minSemester?: number;
  maxWeek?: number;
  /** 体育场浇冰后不能安排运动。 */
  winterBlocked?: boolean;
  /** 预约制；当前以“安排进周计划”视为完成预约。 */
  reservation?: boolean;
  /** 额外效果，在周结算时与计划一并生效。 */
  effects?: Effects;
  /** 图书馆咖啡：本周学习效率额外加成。 */
  studyBonus?: number;
  /** 引擎特殊处理标识。 */
  special?: string;
  /** 跳转到已有界面（超市 / 关系网络）。 */
  link?: 'shop' | 'relations';
  oncePerYear?: boolean;
  unavailableReason?: string;
}

export interface BuildingDef {
  id: string;
  name: string;
  area: string;
  desc: string;
  actions: BuildingActionDef[];
}

export const BUILDINGS: BuildingDef[] = [
  {
    id: 'dorm18',
    name: 'C区18号公寓',
    area: 'C区 · 男生宿舍',
    desc: '最偏僻的一栋男生宿舍，七楼是双人寝室。208 住着你和三个室友。',
    actions: [
      {
        id: 'study-dorm',
        name: '在寝室学习',
        desc: '以 80% 的效率刷题或写代码；环境一般，但省得走路。',
        kind: 'plan',
        planIds: ['P01', 'P02', 'P04', 'P12', 'P15'],
        efficiency: 0.8
      },
      {
        id: 'homework-dorm',
        name: '完成作业',
        desc: '以 80% 效率写作业；每有 1 位组员在场 +5%，最高 110%。',
        kind: 'plan',
        planIds: ['P04'],
        efficiency: 0.8,
        companions: { min: 0, max: 3, bonus: 0.05, maxBonus: 0.3 }
      },
      {
        id: 'sleep-dorm',
        name: '睡觉',
        desc: '回寝室早点睡，恢复精力与压力。',
        kind: 'plan',
        planIds: ['P09']
      },
      {
        id: 'dorm-visit',
        name: '串门',
        desc: '掷 2 个骰子：<5 被宿管发现强制回寝室；>5 串寝成功并降低压力；=12 获得隐藏信息。',
        kind: 'instant',
        special: 'dorm-visit',
        weeklyLimit: 1
      },
      {
        id: 'ask-old-key',
        name: '向宿管打听老教学楼',
        desc: '获得过隐藏信息后，宿管会告诉你老教学楼钥匙放在哪里；仅限一次。',
        kind: 'instant',
        special: 'ask-old-key',
        weeklyLimit: 1
      }
    ]
  },
  {
    id: 'dorm26',
    name: 'C区26号公寓',
    area: 'C区 · 女生宿舍',
    desc: '紧邻三号大门，楼下总能闻到烤冷面的醋香。约人吃饭、散步和表白都从这里开始。',
    actions: [
      {
        id: 'date-26',
        name: '约女同学吃饭',
        desc: '和关系不错的女同学吃饭，恢复压力；约完后才会解锁送她回寝室。',
        kind: 'plan',
        planIds: ['P06'],
        weeklyLimit: 1,
        target: 'femaleFriend',
        special: 'date-female'
      },
      {
        id: 'walk',
        name: '在楼下散步',
        desc: '掷 2 个骰子：<5 被熟人发现、名声下降；>5 遇到心仪对象，压力下降且爱情值增加；=12 获得隐藏信息。',
        kind: 'instant',
        special: 'walk',
        weeklyLimit: 1
      },
      {
        id: 'send-back',
        name: '送女生回寝室',
        desc: '约过异性外出后才解锁。少量增加友情值/爱情值；对辅导员不可用。',
        kind: 'instant',
        special: 'send-back',
        weeklyLimit: 1,
        requiresFlag: 'wentOutFemale',
        target: 'femaleFriend'
      },
      {
        id: 'confess',
        name: '表白',
        desc: '选定暗恋目标，并带上红玫瑰与精心手工礼品。',
        kind: 'link',
        link: 'relations'
      }
    ]
  },
  {
    id: 'lingzhi',
    name: '凌志楼',
    area: 'A区 · 公共教学楼',
    desc: '最标志性的复古教学楼，公共必修课、选修课和大部分考试都在这里。',
    actions: [
      {
        id: 'study-lingzhi',
        name: '自习',
        desc: '确认教室这段时间没课，以 90% 的效率自习。',
        kind: 'plan',
        planIds: ['P01', 'P02', 'P04', 'P12', 'P15'],
        efficiency: 0.9
      },
      {
        id: 'group-lingzhi',
        name: '结伴自习',
        desc: '最多邀请 3 位同学，以 110% 的效率自习；每周最多累计两次。',
        kind: 'plan',
        planIds: ['P01', 'P02'],
        efficiency: 1.1,
        weeklyLimit: 2,
        companions: { min: 1, max: 3 }
      },
      {
        id: 'class-lingzhi',
        name: '上课',
        desc: '按课表系统学习，效率 85%–100%，受压力影响。',
        kind: 'plan',
        planIds: ['P19'],
        efficiency: 1,
        pressureEfficiency: true
      },
      {
        id: 'visit-teacher',
        name: '拜访赵老师',
        desc: '聊学业或竞赛想法，少量增加压力，也会多一点底气。',
        kind: 'instant',
        special: 'visit-teacher',
        weeklyLimit: 1
      },
      {
        id: 'exam-lingzhi',
        name: '期末考试',
        desc: '第 13 周后的大部分课程考试在这里举行。',
        kind: 'unsupported',
        unavailableReason: '考试由第 13 周后的考试系统自动进行，不需要单独安排。'
      },
      {
        id: 'outsider',
        name: '结识校外人员',
        desc: '在凌志楼学习时有机会认识来打卡的外校学生。',
        kind: 'unsupported',
        unavailableReason: '文档只写“有概率增加名声”，没有给出概率与触发方式，暂不另造随机事件。'
      }
    ]
  },
  {
    id: 'huiwen',
    name: '汇文楼',
    area: 'B区 · 综合教学楼',
    desc: '最大的教学楼，中央空调和线上预约系统；地下一至三层是社团活动中心，后门连着快递驿站。',
    actions: [
      {
        id: 'study-huiwen',
        name: '自习（线上预约）',
        desc: '提前预约空教室，以 100% 的效率自习。第 12 周前每周最多两次，12 周后单独自习不限次数。',
        kind: 'plan',
        planIds: ['P01', 'P02', 'P04', 'P12', 'P15'],
        efficiency: 1,
        reservation: true,
        weeklyLimit: 2,
        limitSwitchWeek: 12,
        weeklyLimitAfterSwitch: 0
      },
      {
        id: 'group-huiwen',
        name: '结伴自习',
        desc: '最多邀请 3 位同学，以 120% 的效率自习；每周最多累计两次。',
        kind: 'plan',
        planIds: ['P01', 'P02'],
        efficiency: 1.2,
        weeklyLimit: 2,
        companions: { min: 1, max: 3 }
      },
      {
        id: 'class-huiwen',
        name: '上课',
        desc: '按课表系统学习，效率 85%–100%，受压力影响。',
        kind: 'plan',
        planIds: ['P19'],
        efficiency: 1,
        pressureEfficiency: true
      },
      {
        id: 'club-huiwen',
        name: '社团活动',
        desc: '加入社团后，可以到地下活动中心参加内部活动。',
        kind: 'plan',
        planIds: ['P07'],
        weeklyLimit: 1,
        requiresFlag: 'club'
      },
      {
        id: 'pickup',
        name: '取快递',
        desc: '购物后快递会发到汇文楼驿站；本周内取回。',
        kind: 'instant',
        special: 'pickup',
        weeklyLimit: 1,
        requiresFlag: 'packagePending'
      }
    ]
  },
  {
    id: 'lize',
    name: '丽泽楼',
    area: 'C区 · 实验教学楼',
    desc: '最新的教学楼，一至三层全是机房；没有空调，电脑一起运行时像蒸笼。',
    actions: [
      {
        id: 'class-lize',
        name: '上机 / 实验课',
        desc: '需要鞋套才能进机房；以 85%–100% 的效率完成实验，受压力影响。',
        kind: 'plan',
        planIds: ['P19'],
        efficiency: 1,
        pressureEfficiency: true,
        requiresItem: 'shoe-cover',
        consumeItem: 'shoe-cover'
      },
      {
        id: 'contact-mentor',
        name: '联系导员',
        desc: '和戚姐聊聊，少一点迷茫，恢复一些压力。',
        kind: 'instant',
        special: 'contact-mentor',
        weeklyLimit: 1
      },
      {
        id: 'ask-teacher-card',
        name: '帮戚姐整理资料',
        desc: '友情达到 50% 后，戚姐会把教师饭卡借给你；仅限一次。',
        kind: 'instant',
        special: 'ask-teacher-card',
        weeklyLimit: 1
      },
      {
        id: 'psych',
        name: '心理干预',
        desc: '压力大于 70 时解锁，与心理医生沟通，恢复压力。',
        kind: 'instant',
        special: 'psych',
        weeklyLimit: 1,
        minPressure: 70
      },
      {
        id: 'tech-club',
        name: '科技创新者协会',
        desc: '加入科协；与学生会互斥。加入后每周可以来这里开例会。',
        kind: 'instant',
        special: 'join-tech-club',
        weeklyLimit: 1,
        requiresNoFlag: 'techClub'
      },
      {
        id: 'meeting-tech',
        name: '科协例会',
        desc: '每周例会：推进项目、积累技能与名声。',
        kind: 'instant',
        special: 'meeting-tech',
        weeklyLimit: 1,
        requiresFlag: 'techClub'
      },
      {
        id: 'student-union',
        name: '学生会',
        desc: '加入学生会；与科协互斥。加入后每周可以来这里开例会。',
        kind: 'instant',
        special: 'join-student-union',
        weeklyLimit: 1,
        requiresNoFlag: 'studentUnion'
      },
      {
        id: 'meeting-union',
        name: '学生会例会',
        desc: '每周例会：对接班级与学院事务，积累组织经验与名声。',
        kind: 'instant',
        special: 'meeting-union',
        weeklyLimit: 1,
        requiresFlag: 'studentUnion'
      },
      {
        id: 'grade-confirm',
        name: '成绩确认',
        desc: '大四上开放，确认成绩后查询保研名额。',
        kind: 'instant',
        special: 'grade-confirm',
        weeklyLimit: 1,
        minSemester: 6,
        requiresNoFlag: 'gradeConfirmed'
      }
    ]
  },
  {
    id: 'activity',
    name: '大学生活动中心',
    area: 'B区 · 活动场馆',
    desc: '中小型活动、社团对外活动与公益活动的场地。',
    actions: [
      {
        id: 'social-practice',
        name: '社会实践',
        desc: '在这里报名并集合，增加名声。',
        kind: 'instant',
        special: 'social-practice',
        weeklyLimit: 1
      },
      {
        id: 'club-activity',
        name: '社团活动',
        desc: '参与活动，放松心情、减少压力，并增加一点名声。',
        kind: 'plan',
        planIds: ['P07'],
        weeklyLimit: 1,
        requiresFlag: 'club'
      },
      {
        id: 'job-talk',
        name: '企业宣讲',
        desc: '大三开启，参加春招和秋招宣讲。',
        kind: 'instant',
        special: 'job-talk',
        weeklyLimit: 1,
        minSemester: 4
      },
      {
        id: 'labor',
        name: '义务劳动',
        desc: '名声降到 -50 时解锁；增加压力，也把名声一点点挣回来。',
        kind: 'instant',
        special: 'labor',
        weeklyLimit: 1,
        maxFame: -50
      },
      {
        id: 'host-event',
        name: '举行活动',
        desc: '名声达到 70 时解锁，举办校级小活动；每年限一次。',
        kind: 'instant',
        special: 'host-event',
        weeklyLimit: 1,
        minFame: 70,
        oncePerYear: true
      },
      {
        id: 'volunteer-activity',
        name: '参与公益活动',
        desc: '社团周或美食周开放；参加公益活动，结交朋友并增加名声。',
        kind: 'instant',
        special: 'volunteer-activity',
        weeklyLimit: 1
      }
    ]
  },
  {
    id: 'canteen',
    name: '食堂',
    area: 'A / B / C区',
    desc: '三个食堂菜品不同。无特殊安排时默认在 A 食堂就餐。',
    actions: [
      {
        id: 'meal-a',
        name: '在 A 食堂用餐',
        desc: '价格亲民，三餐按时供应；默认按 15 元/顿结算。',
        kind: 'instant',
        special: 'meal-a'
      },
      {
        id: 'meal-b',
        name: '在 B 食堂用餐',
        desc: '价格中等，以快餐为主；文档未给具体价格，暂按 20 元/顿结算。',
        kind: 'instant',
        special: 'meal-b'
      },
      {
        id: 'meal-c',
        name: '预定 C 食堂聚餐',
        desc: '价格偏高，需要提前一天预定；文档未给具体价格，暂按 30 元/顿结算。',
        kind: 'instant',
        special: 'meal-c',
        weeklyLimit: 1
      },
      {
        id: 'teacher-window',
        name: '教师窗口用餐',
        desc: '需要教师饭卡。极低价格；累计进入 5 次后每次掷 1 骰，双数会被赶出并失去饭卡。',
        kind: 'instant',
        special: 'teacher-window',
        weeklyLimit: 1
      }
    ]
  },
  {
    id: 'library',
    name: '图书馆',
    area: 'A区 · 图书馆',
    desc: '刚翻新过的图书馆，夜晚灯火通明，咖啡很香。',
    actions: [
      {
        id: 'study-library',
        name: '自习（预约）',
        desc: '预约后以 110% 的效率自习。第 12 周前每周最多预约两次，12 周后每周最多一次。',
        kind: 'plan',
        planIds: ['P01', 'P02', 'P04', 'P12', 'P15'],
        efficiency: 1.1,
        reservation: true,
        weeklyLimit: 2,
        limitSwitchWeek: 12,
        weeklyLimitAfterSwitch: 1
      },
      {
        id: 'coffee',
        name: '来杯咖啡',
        desc: '本周学习效率 +10%，但当晚睡觉恢复的压力值 -1。',
        kind: 'instant',
        special: 'coffee',
        weeklyLimit: 1
      },
      {
        id: 'share-table',
        name: '拼桌',
        desc: '未提前预约时尝试拼桌。掷 1 个骰子：≤3 失败回宿舍；>3 成功，以 100% 效率学习并少量增加名声。',
        kind: 'instant',
        special: 'share-table',
        weeklyLimit: 1
      }
    ]
  },
  {
    id: 'clinic',
    name: '医务室',
    area: 'B区 · 校医院',
    desc: '处理常见疾病，也能做志愿服务和简单检查。',
    actions: [
      {
        id: 'clinic-volunteer',
        name: '志愿服务',
        desc: '维持秩序、帮助师生，增加名声。',
        kind: 'instant',
        special: 'clinic-volunteer',
        weeklyLimit: 1
      },
      {
        id: 'checkup',
        name: '检查身体',
        desc: '确认自己的状态，减少压力；文档未给费用，暂按 10 元/次。',
        kind: 'instant',
        special: 'checkup',
        weeklyLimit: 1
      },
      {
        id: 'physical-exam',
        name: '体检',
        desc: '学校体检周开放；按学校要求完成体检。',
        kind: 'instant',
        special: 'physical-exam',
        weeklyLimit: 1
      }
    ]
  },
  {
    id: 'supermarket',
    name: '超市',
    area: '各教学楼 / 宿舍附近',
    desc: '补给站。冰红茶、香飘飘、辣条、方便面、巧克力、脉动、鞋套与听力耳机都在这里。',
    actions: [
      {
        id: 'open-shop',
        name: '购物',
        desc: '打开超市，购买道具；购买后自动进入背包。',
        kind: 'link',
        link: 'shop'
      }
    ]
  },
  {
    id: 'oldbuilding',
    name: '老教学楼',
    area: 'C区边缘',
    desc: '荒废已久，论坛上有很多传说。夜里阴风阵阵。',
    actions: [
      {
        id: 'old-building',
        name: '探索',
        desc: '获得老教学楼钥匙后开放；最少 5 人前往。',
        kind: 'instant',
        special: 'old-building',
        weeklyLimit: 1,
        requiresItem: 'old-key'
      }
    ]
  },
  {
    id: 'gym',
    name: '体育馆',
    area: '正门旁 · 室内场馆',
    desc: '篮球场、羽毛球场、排球场、体操馆与游泳馆；最大的场馆能容纳七千人。',
    actions: [
      {
        id: 'pe-gym',
        name: '上体育课（室内）',
        desc: '选了室内体育课后在这里上课，以 100% 的效率完成体育练习。',
        kind: 'plan',
        planIds: ['P19'],
        efficiency: 1
      },
      {
        id: 'sport-gym',
        name: '运动（预约）',
        desc: '预约后运动，增加友情、减少压力；每周最多一次。',
        kind: 'plan',
        planIds: ['P10'],
        weeklyLimit: 1,
        reservation: true,
        target: 'friend'
      },
      {
        id: 'concert',
        name: '演唱会',
        desc: '需要当日购买的演唱会门票，约当前爱情值最高的女性朋友双人参加，大幅增加爱情值。',
        kind: 'instant',
        special: 'concert',
        weeklyLimit: 1
      },
      {
        id: 'concert-gift',
        name: '把门票送给男性朋友',
        desc: '把演唱会门票送给一位男性朋友，大幅增加友情值。',
        kind: 'instant',
        special: 'concert-gift',
        weeklyLimit: 1,
        target: 'maleFriend'
      },
      {
        id: 'pe-exam',
        name: '体育期末考试',
        desc: '第 13 周后，大部分体育期末考试在这里举行。',
        kind: 'unsupported',
        unavailableReason: '考试由第 13 周后的考试系统自动进行。'
      }
    ]
  },
  {
    id: 'stadium',
    name: '体育场',
    area: 'A区正中心',
    desc: '像学校眼睛一样的露天体育场；每年冬天会被浇成冰场。',
    actions: [
      {
        id: 'pe-stadium',
        name: '上体育课（室外）',
        desc: '篮球、短跑、足球等室外体育课在这里上课，以 100% 的效率完成体育练习。',
        kind: 'plan',
        planIds: ['P19'],
        efficiency: 1
      },
      {
        id: 'sport-stadium',
        name: '运动（预约）',
        desc: '预约后运动，增加友情、减少压力；每周最多两次。冬季第 9 周后浇冰，无法安排运动。',
        kind: 'plan',
        planIds: ['P10'],
        weeklyLimit: 2,
        reservation: true,
        target: 'friend',
        winterBlocked: true
      },
      {
        id: 'campus-run',
        name: '校园跑',
        desc: '完成一次校园跑；每学期至少完成 7 次。',
        kind: 'instant',
        special: 'campus-run',
        weeklyLimit: 1
      },
      {
        id: 'music-festival',
        name: '音乐节',
        desc: '每隔一年的下半年在这里举行，可以和朋友一起参加。',
        kind: 'unsupported',
        unavailableReason: '隔年音乐节的事件与年份规则尚未定义。'
      },
      {
        id: 'sports-meet',
        name: '运动会',
        desc: '每年上半学期举行，第二天下午闭幕。',
        kind: 'unsupported',
        unavailableReason: '运动会是独立的多日事件，当前周计划系统没有对应载体。'
      },
      {
        id: 'military',
        name: '军训',
        desc: '新生报到后开始，共持续十五天。',
        kind: 'unsupported',
        unavailableReason: '军训已由第 1–3 周的“军训方阵 / 通讯员”窗口承载。'
      },
      {
        id: 'pe-exam-stadium',
        name: '体育期末考试',
        desc: '小部分体育期末考试在这里举行。',
        kind: 'unsupported',
        unavailableReason: '考试由第 13 周后的考试系统自动进行。'
      }
    ]
  }
];

export const BUILDING_BY_ID = new Map(BUILDINGS.map((building) => [building.id, building]));

export function findBuildingAction(buildingId: string, actionId: string): BuildingActionDef | null {
  return BUILDING_BY_ID.get(buildingId)?.actions.find((action) => action.id === actionId) ?? null;
}
