CREATE TABLE script_routine (
	id BIGINT GENERATED ALWAYS AS IDENTITY,
	owner_id VARCHAR NOT NULL,
	agent_id BIGINT NOT NULL,
	name VARCHAR(80) NOT NULL,
	schedule_kind VARCHAR(16) NOT NULL,
	schedule_spec JSON NOT NULL,
	timezone VARCHAR DEFAULT 'UTC' NOT NULL,
	needs_network BOOLEAN DEFAULT false NOT NULL,
	timeout_seconds INTEGER DEFAULT '60' NOT NULL,
	approved_version_id BIGINT,
	approved_sha256 VARCHAR(64),
	tested_at TIMESTAMP WITH TIME ZONE,
	enabled BOOLEAN DEFAULT false NOT NULL,
	paused_reason TEXT,
	next_run_at TIMESTAMP WITH TIME ZONE,
	last_run_at TIMESTAMP WITH TIME ZONE,
	consecutive_failures INTEGER DEFAULT '0' NOT NULL,
	run_count INTEGER DEFAULT '0' NOT NULL,
	wake_count INTEGER DEFAULT '0' NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(agent_id) REFERENCES agent (id) ON DELETE CASCADE
);

CREATE INDEX ix_script_routine_enabled_next_run_at ON script_routine (enabled, next_run_at);

CREATE INDEX ix_script_routine_owner_agent ON script_routine (owner_id, agent_id);

CREATE TABLE script_routine_run (
	id BIGINT GENERATED ALWAYS AS IDENTITY,
	routine_id BIGINT NOT NULL,
	trigger VARCHAR(16) NOT NULL,
	state VARCHAR(16) NOT NULL,
	sha256 VARCHAR(64),
	mechanism VARCHAR(32),
	started_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	duration_ms INTEGER,
	exit_code INTEGER,
	output TEXT,
	truncated BOOLEAN DEFAULT false NOT NULL,
	woke_bot BOOLEAN DEFAULT false NOT NULL,
	thread_id BIGINT,
	notices INTEGER DEFAULT '0' NOT NULL,
	error TEXT,
	PRIMARY KEY (id),
	FOREIGN KEY(routine_id) REFERENCES script_routine (id) ON DELETE CASCADE
);

CREATE INDEX ix_script_routine_run_routine ON script_routine_run (routine_id, id);

CREATE TABLE script_routine_version (
	id BIGINT GENERATED ALWAYS AS IDENTITY,
	routine_id BIGINT NOT NULL,
	status VARCHAR(16) NOT NULL,
	name VARCHAR(80) NOT NULL,
	schedule_kind VARCHAR(16) NOT NULL,
	schedule_spec JSON NOT NULL,
	timezone VARCHAR NOT NULL,
	needs_network BOOLEAN DEFAULT false NOT NULL,
	timeout_seconds INTEGER NOT NULL,
	script TEXT NOT NULL,
	sha256 VARCHAR(64) NOT NULL,
	size_bytes INTEGER NOT NULL,
	explanation TEXT DEFAULT '' NOT NULL,
	created_by VARCHAR(16) NOT NULL,
	turn_id BIGINT,
	thread_id BIGINT,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	approved_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	FOREIGN KEY(routine_id) REFERENCES script_routine (id) ON DELETE CASCADE
);

CREATE INDEX ix_script_routine_version_routine ON script_routine_version (routine_id, status);
