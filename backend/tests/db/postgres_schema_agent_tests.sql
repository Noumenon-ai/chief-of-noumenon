CREATE TABLE agent_test (
	id BIGINT GENERATED ALWAYS AS IDENTITY,
	owner_id VARCHAR NOT NULL,
	agent_id BIGINT NOT NULL,
	lead_thread_id BIGINT NOT NULL,
	thread_id BIGINT,
	turn_id BIGINT,
	sample TEXT NOT NULL,
	required_apps JSON NOT NULL,
	missing_apps JSON NOT NULL,
	revision VARCHAR NOT NULL,
	status VARCHAR NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	finished_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	FOREIGN KEY(agent_id) REFERENCES agent (id) ON DELETE CASCADE,
	FOREIGN KEY(lead_thread_id) REFERENCES thread (id) ON DELETE CASCADE,
	UNIQUE (thread_id),
	FOREIGN KEY(thread_id) REFERENCES thread (id) ON DELETE CASCADE
);

CREATE INDEX ix_agent_test_agent_id ON agent_test (agent_id);

CREATE INDEX ix_agent_test_owner_id ON agent_test (owner_id);
