from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field


class JobCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    thread_id: int = Field(gt=0, le=9223372036854775807)
    agent_id: int = Field(gt=0, le=9223372036854775807)
    work_item_id: int | None = Field(default=None, gt=0, le=9223372036854775807)
    goal: str = Field(min_length=1, max_length=20000)
    request_key: str = Field(min_length=16, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    approval_mode: Literal["ask", "accept_edits", "approve_for_me", "plan"] = "ask"
    attachment_ids: list[Annotated[str, Field(pattern=r"^[0-9a-f]{32}$")]] = Field(default_factory=list, max_length=8)


class JobChange(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    correction: str = Field(min_length=1, max_length=20000)
