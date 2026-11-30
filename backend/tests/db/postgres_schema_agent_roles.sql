CREATE TABLE agent_role (
	agent_id BIGINT NOT NULL,
	owner_id VARCHAR NOT NULL,
	config JSON NOT NULL,
	status VARCHAR NOT NULL,
	checkin_id BIGINT NOT NULL,
	report_id BIGINT NOT NULL,
	report_thread_id BIGINT,
	last_report_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (agent_id),
	FOREIGN KEY(agent_id) REFERENCES agent (id) ON DELETE CASCADE,
	UNIQUE (checkin_id),
	FOREIGN KEY(checkin_id) REFERENCES routine (id),
	UNIQUE (report_id),
	FOREIGN KEY(report_id) REFERENCES routine (id),
	FOREIGN KEY(report_thread_id) REFERENCES thread (id) ON DELETE SET NULL
);
