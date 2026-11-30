from datetime import UTC, datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from app.services import routine_schedule


class RoleConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    title: str = Field(min_length=1, max_length=60)
    duties: list[str] = Field(default_factory=list, max_length=12)
    timezone: str = Field(default="UTC", max_length=80)
    days: list[int] = Field(default_factory=lambda: [1, 2, 3, 4, 5], min_length=1, max_length=7)
    any_time: bool = False
    start: str = Field(default="09:00", pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    end: str = Field(default="17:00", pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    checkin_kind: Literal["interval", "weekdays", "cron", "once", "manual"] = "interval"
    checkin_spec: dict = Field(default_factory=lambda: {"every_minutes": 60})
    report_frequency: Literal["daily", "weekly"] = "daily"
    report_day: int = Field(default=5, ge=0, le=6)
    report_time: str = Field(default="17:00", pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    max_items: int = Field(default=3, ge=1, le=10)

    @field_validator("title")
    @classmethod
    def title_text(cls, value):
        if not value.strip():
            raise ValueError("A job title is required")
        return value.strip()

    @field_validator("duties")
    @classmethod
    def duty_text(cls, value):
        if any(not d.strip() or len(d) > 500 for d in value):
            raise ValueError("Each duty must contain 1 to 500 characters")
        return [d.strip() for d in value]

    @field_validator("days")
    @classmethod
    def valid_days(cls, value):
        if len(set(value)) != len(value) or any(d < 0 or d > 6 for d in value):
            raise ValueError("Choose distinct days from Sunday (0) to Saturday (6)")
        return value

    @model_validator(mode="after")
    def schedule(self):
        routine_schedule.zone(self.timezone)
        self.checkin_spec = routine_schedule.normalize(self.checkin_kind, self.checkin_spec, self.timezone, now=datetime.now(UTC))
        if not self.any_time and self.start == self.end:
            raise ValueError("Choose different working-hours start and end times")
        return self


class RoleState(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    status: Literal["off", "on", "paused"]
    confirmed: bool = False


class RoleTodo(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    title: str = Field(min_length=1, max_length=200)


class RoleProgress(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    item_id: int = Field(gt=0)
    status: Literal["doing", "waiting", "review"]
    note: str = Field(min_length=1, max_length=1000)

    @field_validator("note")
    @classmethod
    def meaningful_note(cls, value):
        if not value.strip():
            raise ValueError("A progress note is required")
        return value.strip()
