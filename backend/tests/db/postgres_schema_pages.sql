CREATE TABLE page (
	id BIGINT GENERATED ALWAYS AS IDENTITY,
	owner_id VARCHAR NOT NULL,
	agent_id BIGINT NOT NULL,
	title VARCHAR(120) NOT NULL,
	current_version INTEGER NOT NULL,
	size_bytes INTEGER NOT NULL,
	interactive BOOLEAN DEFAULT false NOT NULL,
	thread_id BIGINT,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(agent_id) REFERENCES agent (id) ON DELETE CASCADE
);

CREATE INDEX ix_page_owner_agent ON page (owner_id, agent_id);

CREATE TABLE page_version (
	id BIGINT GENERATED ALWAYS AS IDENTITY,
	page_id BIGINT NOT NULL,
	version INTEGER NOT NULL,
	html TEXT NOT NULL,
	size_bytes INTEGER NOT NULL,
	created_by VARCHAR(16) NOT NULL,
	turn_id BIGINT,
	restored_from INTEGER,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (page_id, version),
	FOREIGN KEY(page_id) REFERENCES page (id) ON DELETE CASCADE
);
