export const sourceDialogues = ['李四，系统在删除证据！', '别碰主机，跟我去机房。', '证据拿到了。', '现在你知道谁在控制它了。'];
export const fixture = {
  title: '删除的证据', genre: '科幻悬疑', logline: '张三与李四从大厅进入机房，取出证据后发现幕后控制者。',
  sourceMode: 'novel-to-storyboard', targetDuration: '60s', planningShotDuration: 8, language: '中文', visualStyle: '3d-animation',
  characters: [
    { id: 'char-1', name: '张三', gender: '男', age: '28', personality: '谨慎果断', visualPrompt: '年轻东亚男性，短黑发，深蓝夹克', variations: [] },
    { id: 'char-2', name: '李四', gender: '女', age: '32', personality: '冷静，隐藏秘密', visualPrompt: '年轻东亚女性，棕色长发，灰色西装', variations: [] },
  ],
  scenes: [
    { id: 'scene-1', location: '科技公司大厅', time: '夜晚', atmosphere: '冷色灯光，警报闪烁' },
    { id: 'scene-2', location: '服务器机房', time: '同夜，紧接上场', atmosphere: '红色警示灯，紧张压迫' },
  ],
  props: [{ id: 'prop-1', name: '加密U盘', category: '科技设备', description: '装有证据的银色U盘' }],
  storyParagraphs: [
    { id: 1, sceneRefId: 'scene-1', text: '张三冲进科技公司大厅，在李四左侧停下，发现屏幕记录正在自动消失。\n张三：李四，系统在删除证据！\n李四：别碰主机，跟我去机房。\n李四转身领路，张三跟随她离开大厅，奔向走廊尽头的机房。' },
    { id: 2, sceneRefId: 'scene-2', text: '两人从走廊跑进服务器机房。李四停在门旁，张三到主机前，拔出插在主机上的加密U盘，把它握在右手，警报声突然停止。\n张三：证据拿到了。\n李四锁上机房门，回头看张三。\n李四：现在你知道谁在控制它了。\n张三握紧U盘，望向她，意识到自己被困。' },
  ],
};
export const rawScript = fixture.storyParagraphs.map(p => p.text).join('\n\n');

// Deliberately harder director fixture: five scenes, four characters, a
// handoff prop, a false accusation, a flashback and a reversal.  It is used
// only by the opt-in live integration test.
export const complexSourceDialogues = [
  '林岚：密钥在我手里，先把门打开。',
  '周野：你昨晚根本没有来过这里。',
  '顾沉：别争了，监控里有第二个人。',
  '林岚：把银色录音笔给我。',
  '周野：这段录音是伪造的。',
  '顾沉：真正的时间戳在备份服务器。',
  '苏禾：你们找到的只是诱饵。',
  '林岚：原来你一直在引我们来这里。',
];
export const complexFixture = {
  title: '回声协议', genre: '悬疑科幻',
  logline: '调查组追查被篡改的监控，经历误导、回忆和道具交接后发现带路者才是设局者。',
  sourceMode: 'novel-to-storyboard', targetDuration: '90s', planningShotDuration: 8, language: '中文', visualStyle: '3d-animation',
  characters: [
    { id: 'cx-lin', name: '林岚', gender: '女', age: '31', personality: '冷静果断，隐藏恐惧', visualPrompt: '短黑发，深灰风衣，银色耳钉', variations: [] },
    { id: 'cx-zhou', name: '周野', gender: '男', age: '29', personality: '多疑，行动急躁', visualPrompt: '卷发，棕色夹克，旧相机', variations: [] },
    { id: 'cx-gu', name: '顾沉', gender: '男', age: '42', personality: '克制，擅长推理', visualPrompt: '鬓角斑白，深蓝大衣，金属眼镜', variations: [] },
    { id: 'cx-su', name: '苏禾', gender: '女', age: '27', personality: '温和外表，操控欲强', visualPrompt: '长发，米色针织衫，红色权限卡', variations: [] },
  ],
  scenes: [
    { id: 'cx-1', location: '废弃档案馆门厅', time: '暴雨夜', atmosphere: '应急灯闪烁，积水反光' },
    { id: 'cx-2', location: '地下档案库', time: '紧接上场', atmosphere: '铁架狭窄，冷雾弥漫' },
    { id: 'cx-3', location: '旧监控室（回忆）', time: '昨夜的记忆片段', atmosphere: '画面断帧，暖色台灯' },
    { id: 'cx-4', location: '备份服务器机房', time: '回到现在', atmosphere: '蓝色指示灯，低频轰鸣' },
    { id: 'cx-5', location: '封闭货梯', time: '数分钟后', atmosphere: '红色权限灯，狭窄压迫' },
  ],
  props: [
    { id: 'cx-key', name: '黑色密钥卡', category: '门禁道具', description: '可打开档案库的黑色密钥卡' },
    { id: 'cx-rec', name: '银色录音笔', category: '证据道具', description: '含有关键录音的银色录音笔' },
    { id: 'cx-camera', name: '旧相机', category: '记录设备', description: '周野随身携带的旧相机' },
    { id: 'cx-red-card', name: '红色权限卡', category: '门禁道具', description: '可控制货梯和服务器门禁的红色权限卡' },
  ],
  storyParagraphs: [
    { id: 1, sceneRefId: 'cx-1', text: '暴雨中林岚刷黑色密钥卡，带周野和顾沉进入废弃档案馆。\n林岚：密钥在我手里，先把门打开。\n周野：你昨晚根本没有来过这里。顾沉发现门禁记录刚被覆盖。' },
    { id: 2, sceneRefId: 'cx-2', text: '三人下到地下档案库，林岚从铁架后取出银色录音笔交给周野。\n顾沉：别争了，监控里有第二个人。\n林岚：把银色录音笔给我。周野迟疑后把录音笔递给她，远处传来货梯启动声。' },
    { id: 3, sceneRefId: 'cx-3', text: '画面切入昨夜的监控回忆：苏禾戴着红色权限卡进入监控室，把录音笔放进抽屉，又故意擦掉时间戳。周野在门外拍下模糊照片。\n周野：这段录音是伪造的。' },
    { id: 4, sceneRefId: 'cx-4', text: '回到现在，顾沉带众人进入备份服务器机房，找到未被篡改的时间戳。\n顾沉：真正的时间戳在备份服务器。苏禾从暗处出现，手里拿着红色权限卡。\n苏禾：你们找到的只是诱饵。林岚意识到录音笔已被调包。' },
    { id: 5, sceneRefId: 'cx-5', text: '苏禾按下权限卡，货梯门在四人身后锁死。林岚攥紧录音笔，看见里面没有电池。\n林岚：原来你一直在引我们来这里。苏禾微笑，电梯开始下坠，顾沉猛地拍向急停按钮。' },
  ],
};
export const complexRawScript = complexFixture.storyParagraphs.map(p => p.text).join('\n\n');
