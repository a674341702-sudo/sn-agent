/**
 * Extra story beats for 7–10-photo merchant projects.
 * These avoid cycling the first six generic roles when a merchant uploads
 * a larger set of real photos.
 */
export const MERCHANT_SHOT_EXTENSIONS = {
  '餐饮探店': [
    { role: '菜品近景', caption: '把招牌细节再看清楚', tip: '用近景突出真实菜品的色泽与摆盘' },
    { role: '用餐体验', caption: '真实用餐场景与体验', tip: '展示真实桌面、餐具或用餐过程' },
    { role: '门店氛围', caption: '再看看店里的整体氛围', tip: '用不同角度补充环境，不重复同一张全景' },
    { role: '品牌收尾', caption: '记住这家店，欢迎到店体验', tip: '用清晰门头或品牌标识完成收尾' }
  ],
  '商品宣传': [
    { role: '材质特写', caption: '再看一处产品细节', tip: '选择与前面不同的真实细节区域' },
    { role: '实际使用', caption: '放进真实场景体验一下', tip: '展示真实使用方式，不增加未证实功能' },
    { role: '包装与配件', caption: '包装和配件信息一目了然', tip: '只展示素材中实际包含的包装和配件' },
    { role: '品牌收尾', caption: '想了解更多，欢迎进店咨询', tip: '用品牌、陈列或门店画面收尾' }
  ],
  '服装穿搭': [
    { role: '穿搭细节', caption: '再看看版型与搭配细节', tip: '选择不同于整体穿搭的局部细节' },
    { role: '搭配变化', caption: '换个角度看整体搭配', tip: '展示真实存在的另一种搭配组合' },
    { role: '店铺陈列', caption: '店内陈列与款式选择', tip: '拍摄与前面不同的陈列区域' },
    { role: '试穿引导', caption: '欢迎到店试穿，找到合适风格', tip: '用门店或试衣区域自然收尾' }
  ],
  '美容美发': [
    { role: '服务准备', caption: '服务前的准备细节', tip: '展示真实的工具、用品和卫生准备' },
    { role: '空间细节', caption: '再看看空间与设备细节', tip: '选择不同于环境全景的局部画面' },
    { role: '真实案例', caption: '真实案例展示，效果因人而异', tip: '仅使用获得授权的真实案例素材' },
    { role: '预约收尾', caption: '想了解项目，可以预约咨询', tip: '用门店标识或真实预约方式收尾' }
  ],
  '酒店民宿': [
    { role: '床品细节', caption: '床品与入住细节近距离呈现', tip: '拍摄真实床品、灯光或家具细节' },
    { role: '卫浴设施', caption: '卫浴与实际设施展示', tip: '只展示真实存在且可使用的设施' },
    { role: '窗景氛围', caption: '从窗边感受空间氛围', tip: '使用真实窗景，不虚构周边景观' },
    { role: '入住收尾', caption: '入住日期与房态欢迎咨询', tip: '用前台、入口或预订方式收尾' }
  ],
  '休闲娱乐': [
    { role: '体验细节', caption: '体验项目的细节展示', tip: '突出真实开放项目的细节' },
    { role: '现场氛围', caption: '现场氛围与真实体验', tip: '补充不同区域或不同视角' },
    { role: '设施特写', caption: '设施与环境细节一览', tip: '拍摄真实设施，不暗示未开放项目' },
    { role: '到店收尾', caption: '计划体验，欢迎提前咨询', tip: '以门店标识或真实预约信息收尾' }
  ],
  '其他门店': [
    { role: '产品细节', caption: '再近距离看看特色细节', tip: '选择一项真实产品或服务细节' },
    { role: '服务体验', caption: '真实服务场景补充展示', tip: '只呈现素材中实际发生的服务' },
    { role: '空间氛围', caption: '换个角度看看门店空间', tip: '补充不同区域，避免重复全景' },
    { role: '品牌收尾', caption: '欢迎到店了解更多', tip: '用门头或品牌标识完成收尾' }
  ]
};
