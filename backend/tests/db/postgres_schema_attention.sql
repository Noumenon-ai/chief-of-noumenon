CREATE TABLE owner_activity (
	session_id BIGINT NOT NULL,
	owner_id VARCHAR NOT NULL,
	last_activity_at TIMESTAMP WITH TIME ZONE NOT NULL,
	away_since TIMESTAMP WITH TIME ZONE,
	away_until TIMESTAMP WITH TIME ZONE,
	dismissed BOOLEAN NOT NULL,
	PRIMARY KEY (session_id),
	FOREIGN KEY(session_id) REFERENCES auth_session (id) ON DELETE CASCADE
);

CREATE TABLE push_subscription (
	id BIGINT GENERATED ALWAYS AS IDENTITY,
	owner_id VARCHAR NOT NULL,
	session_id BIGINT NOT NULL,
	endpoint VARCHAR(2048) NOT NULL,
	endpoint_hash VARCHAR(64) NOT NULL,
	p256dh VARCHAR(100) NOT NULL,
	auth VARCHAR(32) NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE NOT NULL,
	last_success_at TIMESTAMP WITH TIME ZONE,
	failure_count INTEGER NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(session_id) REFERENCES auth_session (id) ON DELETE CASCADE,
	UNIQUE (endpoint_hash)
);

CREATE INDEX ix_push_subscription_owner_id ON push_subscription (owner_id);

CREATE TABLE push_delivery (
	id BIGINT GENERATED ALWAYS AS IDENTITY,
	subscription_id BIGINT NOT NULL,
	event_key VARCHAR(180) NOT NULL,
	kind VARCHAR(60) NOT NULL,
	url VARCHAR(200) NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE NOT NULL,
	next_attempt_at TIMESTAMP WITH TIME ZONE NOT NULL,
	attempts INTEGER NOT NULL,
	status VARCHAR(20) NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (subscription_id, event_key),
	FOREIGN KEY(subscription_id) REFERENCES push_subscription (id) ON DELETE CASCADE
);
