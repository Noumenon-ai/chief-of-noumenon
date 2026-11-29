CREATE TABLE workspace_job (
	id BIGINT GENERATED ALWAYS AS IDENTITY,
	owner_id VARCHAR NOT NULL,
	request_key VARCHAR(64) NOT NULL,
	thread_id BIGINT NOT NULL,
	agent_id BIGINT NOT NULL,
	work_item_id BIGINT,
	workspace TEXT NOT NULL,
	identity JSON,
	goal TEXT NOT NULL,
	attachments JSON NOT NULL,
	approval_mode VARCHAR NOT NULL,
	status VARCHAR NOT NULL,
	turn_id BIGINT,
	plan TEXT,
	summary TEXT,
	outcome VARCHAR,
	error TEXT,
	checkpoint_at TIMESTAMP WITH TIME ZONE,
	checkpoint_deleted_at TIMESTAMP WITH TIME ZONE,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	finished_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	UNIQUE (owner_id, request_key)
);

CREATE INDEX ix_workspace_job_owner_status ON workspace_job (owner_id, status);

CREATE TABLE workspace_job_file (
	id BIGINT GENERATED ALWAYS AS IDENTITY,
	job_id BIGINT NOT NULL,
	path TEXT NOT NULL,
	before JSON,
	after JSON,
	change VARCHAR,
	undo VARCHAR,
	PRIMARY KEY (id),
	UNIQUE (job_id, path)
);

CREATE INDEX ix_workspace_job_file_job_id ON workspace_job_file (job_id);
