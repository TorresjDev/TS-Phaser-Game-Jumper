import path from "node:path";
import type { FullResult, Reporter, TestCase, TestResult } from "@playwright/test/reporter";

export interface CompletenessOptions {
	requiredSpecs: string[];
	requiredProjects: string[];
	enforce: boolean;
}

/**
 * Prevents silent false passes when a required spec file is empty, a project runs no tests,
 * or any browser test is skipped during a full or CI run.
 */
export default class CompletenessReporter implements Reporter {
	private readonly requiredSpecs: string[];
	private readonly requiredProjects: string[];
	private readonly enforce: boolean;
	private readonly passedByFile = new Map<string, number>();
	private readonly passedByProject = new Map<string, number>();
	private readonly skippedTests: string[] = [];

	constructor(options: CompletenessOptions) {
		this.requiredSpecs = options.requiredSpecs;
		this.requiredProjects = options.requiredProjects;
		this.enforce = options.enforce;
	}

	onTestEnd(test: TestCase, result: TestResult): void {
		const file = path.basename(test.location.file);
		const project = test.parent.project()?.name;

		if (result.status === "passed") {
			this.passedByFile.set(file, (this.passedByFile.get(file) ?? 0) + 1);
			if (project) {
				this.passedByProject.set(project, (this.passedByProject.get(project) ?? 0) + 1);
			}
			return;
		}

		if (result.status === "skipped") {
			const label = [project ? `[${project}]` : "", file, ...test.titlePath().slice(3)]
				.filter(Boolean)
				.join(" > ");
			this.skippedTests.push(label);
		}
	}

	async onEnd(result: FullResult): Promise<{ status?: FullResult["status"] } | void> {
		if (!this.enforce) {
			return;
		}

		const problems: string[] = [];

		for (const spec of this.requiredSpecs) {
			if ((this.passedByFile.get(spec) ?? 0) === 0) {
				problems.push(`Required browser spec "${spec}" executed 0 passing tests.`);
			}
		}

		for (const project of this.requiredProjects) {
			if ((this.passedByProject.get(project) ?? 0) === 0) {
				problems.push(`Required browser project "${project}" executed 0 passing tests.`);
			}
		}

		if (this.skippedTests.length > 0) {
			problems.push(
				`Unexpected skipped browser test(s) (${this.skippedTests.length}): ${this.skippedTests.join("; ")}`
			);
		}

		if (problems.length === 0) {
			return;
		}

		for (const problem of problems) {
			console.error(`[browser-completeness] ${problem}`);
		}

		// Never mask an existing failure, timeout or interruption.
		if (result.status === "passed") {
			return { status: "failed" };
		}
	}
}
