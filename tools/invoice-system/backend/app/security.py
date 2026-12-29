"""身份与权限。

本服务不实现自己的登录：所有请求都经米奇妙妙屋主站的 /invoice 同源反代进来，
主站在反代时已完成 qs_token 校验，并把用户身份写入 X-QS-User-* 请求头。
服务只监听 127.0.0.1，并校验来源确实是回环地址，防止外部伪造身份头。
"""

from urllib.parse import unquote

from fastapi import HTTPException, Request, status

from .config import TRUST_PROXY_HEADERS
from .schemas import CurrentUser

LOOPBACK = {"127.0.0.1", "::1", "localhost"}


def current_user(request: Request) -> CurrentUser:
    client = request.client.host if request.client else ""
    if TRUST_PROXY_HEADERS and client not in LOOPBACK:
        # 只允许本机反代访问；直接暴露到公网时必须走主站
        raise HTTPException(status.HTTP_403_FORBIDDEN, "请通过米奇妙妙屋主站访问该页面")

    raw_id = request.headers.get("x-qs-user-id")
    if not raw_id:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "未登录或登录已过期")

    try:
        uid = int(raw_id)
    except ValueError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "登录信息无效") from exc

    name = unquote(request.headers.get("x-qs-user-name", ""))
    role = (request.headers.get("x-qs-user-role") or "guest").lower()
    return CurrentUser(id=uid, name=name, role=role)


def require_admin(user: CurrentUser) -> None:
    if user.role == "guest":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "游客账号无权修改")
    if not user.is_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "仅管理员可执行该操作")


def require_login(user: CurrentUser) -> None:
    """只读接口：登录即可。身份已由 current_user 校验，这里仅表达语义。

    游客能打开发票页面，敏感字段由前端统一显示为 ****。
    """
    return


def require_internal(user: CurrentUser) -> None:
    """写操作（上传/删除/导出/批量操作）：游客是外部只读账号，一律拒绝。"""
    if user.role == "guest":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "游客账号无权修改")


def can_view(user: CurrentUser, owner_id: int) -> bool:
    """销项发票是公司内部共享档案：所有登录账号（含游客）都能查看，敏感字段前端打码。"""
    return True
