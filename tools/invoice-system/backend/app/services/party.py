"""购方（客户）身份判定：企业名称 or 个人姓名。

业务口径：个人抬头发票抬头只有姓名、没有纳税人识别号，
发票管理里「客户税号」这一栏对个人票没有意义，统一显示为「个人发票」。

判定原则：宁可漏判也不误判——命中任何企业特征词、或者带着规范的企业税号，
都按企业处理；只有「纯中文姓名形态 + 没有企业税号」才判为个人。
"""

from __future__ import annotations

import re
from datetime import date, datetime

PERSON_TAX_LABEL = "个人发票"

# 企业/组织特征词：命中任意一个就判定为企业
_ORG_WORDS = (
    "公司", "企业", "集团", "工厂", "店", "中心", "超市", "商场", "商铺",
    "工作室", "事务所", "经营部", "服务部", "营业部", "办事处", "合作社",
    "个体", "合伙", "协会", "学会", "商会", "学校", "学院", "大学", "幼儿园",
    "医院", "诊所", "药房", "银行", "信用社", "酒店", "宾馆", "旅馆",
    "餐厅", "饭店", "农庄", "研究所", "研究院", "设计院", "工程", "建筑",
    "装饰", "物流", "运输", "科技", "网络", "信息", "贸易", "商贸", "实业",
    "发展", "投资", "控股", "管理", "咨询", "传媒", "文化", "广告", "教育",
    "培训", "物业", "租赁", "供应链", "商行", "门市", "批发", "经销", "专卖",
)

# 中文姓名形态：2~4 个汉字；含「·」的少数民族姓名按段判断
_PERSON_NAME_RE = re.compile(
    r"^(?:[\u4e00-\u9fa5]{2,4}|[\u4e00-\u9fa5]{2,10}(?:[·•][\u4e00-\u9fa5]{1,10})+)$"
)
# 18 位统一社会信用代码（数字 + 大写字母，不含 I O Z S V）
_USCC_RE = re.compile(r"^[0-9A-HJ-NPQRTUWXY]{18}$")
# 15 / 20 位老纳税人识别号
_OLD_TAX_RE = re.compile(r"^(?:\d{15}|\d{20})$")

# 抬头直接写「个人」的票
_PERSON_ALIASES = {"个人", "个人发票"}


def _looks_id_card(tax: str) -> bool:
    """18 位纯数字里区分身份证号与全数字的统一社会信用代码：看第 7~14 位是否是出生日期。"""
    if not re.fullmatch(r"\d{17}[\dX]", tax):
        return False
    try:
        birth = datetime.strptime(tax[6:14], "%Y%m%d").date()
    except ValueError:
        return False
    return 1900 <= birth.year <= date.today().year


def is_person(name: str, tax_id: str = "") -> bool:
    """客户名称是否为个人姓名。"""
    plain = re.sub(r"\s+", "", name or "")
    tax = re.sub(r"\s+", "", tax_id or "").upper()

    if plain in _PERSON_ALIASES:
        return True
    if not plain:
        return False
    if any(word in plain for word in _ORG_WORDS):
        return False

    looks_person = bool(_PERSON_NAME_RE.match(plain))
    # 正规企业税号（15/20 位老税号、18 位统一社会信用代码）直接否掉：
    # 名称只有两三个字但带着企业税号，多半是企业简称，别误判成个人。
    # 全数字的统一社会信用代码要靠出生日期段排除身份证号，否则「华为」这类会被判成个人。
    if _OLD_TAX_RE.match(tax) or (_USCC_RE.match(tax) and not _looks_id_card(tax)):
        return False
    return looks_person


def display_tax_id(name: str, tax_id: str) -> str:
    """客户税号的展示值：个人抬头显示「个人发票」，其余原样返回。"""
    return PERSON_TAX_LABEL if is_person(name, tax_id) else (tax_id or "")
